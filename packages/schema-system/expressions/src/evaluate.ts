/**
 * Evaluate an expression against an environment.
 *
 * ## Inert by construction
 *
 * The environment answers two questions — what a root name means, and what a function name does —
 * and nothing else is reachable. Property access reads data: an object's own values, an array's
 * entries, a string's length. A function found on the way is read through the same rule `walkPath`
 * applies, which is the rule `$store` learned after it was found to be an execution channel: a
 * **tagged** accessor is a signal and is read; any other function resolves to `undefined`. There is
 * no method call — `a.f(b)` is the library's `f(a, b)` — so a value's own methods are unreachable
 * whatever it is. And a read stops at the page: a DOM node, a window or a storage object answers only
 * the few fields `readField` names for it (`./reach.ts`), so holding one is not a way into the rest.
 *
 * ## Total
 *
 * Nothing here throws on bad input. A missing name is `undefined`, arithmetic on a non-number is
 * arithmetic on 0, a comprehension over a non-list is empty. The checker reports the mistake at
 * validation time, with a column; at paint time the honest answer is "nothing", not a torn-down tree.
 *
 * ## Reactive
 *
 * Reads go through `readValue`, which calls tagged accessors. Run inside a framework memo, every
 * such read is a tracked dependency, and the whole expression re-evaluates when any of them changes
 * — which is exactly what the operator resolvers did with their per-operand `resolvePropFn` calls,
 * with one memo instead of one per operator.
 */
import type { Expr } from './ast';
import { DENIED_PROPERTIES } from './ast';
import { readField } from './reach';
import { REACTIVE_ACCESSOR } from './reactive';
import { asText } from './where';

/**
 * A root whose members are read through a getter rather than as an object's own properties —
 * `local`, whose fields are signals in `context.$local`, and a store, whose accessors must be read
 * by the tagging rule. A namespace in a value position is `undefined`, a store not being a value,
 * unless it was made with a value of its own: a host contract's namespace reads `true` where the
 * host provides it, so a template can ask.
 */
export const NAMESPACE = Symbol('expression-namespace');

export interface Namespace {
  [NAMESPACE]: true;
  get(property: string): unknown;
  /** What the namespace reads as whole, where it reads as anything. */
  whole?: unknown;
}

export function namespace(get: (property: string) => unknown, whole?: unknown): Namespace {
  return whole === undefined ? { [NAMESPACE]: true, get } : { [NAMESPACE]: true, get, whole };
}

/**
 * A function a callback handed over, which an expression may read as a value.
 *
 * The inert rule refuses every untagged function, and that is the right rule for the bag: a
 * template must not obtain a callable from a store. A callback's argument is the other way round —
 * it is the host handing the template something on purpose, and `onReady: { $setLocal: 'save',
 * value: { $: 'event.save' } }` is how a composer's `save()` reaches the button that calls it.
 * Marked rather than let through as-is, so nothing else that happens to be a function is.
 */
const CALLBACK_FUNCTION = Symbol('expression-callback-function');
const RAW = Symbol('expression-callback-raw');

type CallbackNamespace = Namespace & { [RAW]: unknown };

/**
 * The value of a call-time root — `event`, `arg`, `result` — as an expression reads it: its
 * properties are data, its functions are readable (bound to the object they came from), and the
 * whole thing settles back to the raw value, so `{ $: 'arg' }` still hands the argument itself on.
 *
 * Fields are read through `readField`, so the host handing over a payload is not the host handing
 * over the page: an event reads its key and its detail, its target reads its value, and a function
 * is let through only from data — a composer's `save()`, never a DOM method.
 */
export function callbackValue(value: unknown): unknown {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return value;
  const raw = value as Record<string, unknown>;
  const ns = namespace((property) => {
    const member = readField(raw, property);
    if (typeof member === 'function') {
      if (REACTIVE_ACCESSOR in member) return member;
      const bound = (...args: unknown[]) => (member as (...a: unknown[]) => unknown).apply(raw, args);
      (bound as unknown as Record<symbol, true>)[CALLBACK_FUNCTION] = true;
      return bound;
    }
    return callbackValue(member);
  }) as CallbackNamespace;
  ns[RAW] = value;
  return ns;
}

export interface EvaluationEnv {
  /** What a root name means here. `bound: false` when it means nothing. */
  root(name: string): { bound: boolean; value: unknown };
  /** Call a library or host-registered function. `undefined` for a name nothing provides. */
  call(name: string, args: unknown[]): unknown;
}

const isNamespace = (value: unknown): value is Namespace =>
  typeof value === 'object' && value !== null && NAMESPACE in value;

/** Read through a tagged accessor; let a callback's function through; refuse any other function. */
export function readValue(value: unknown): unknown {
  if (typeof value === 'function') {
    if (REACTIVE_ACCESSOR in value) return readValue((value as unknown as () => unknown)());
    return CALLBACK_FUNCTION in value ? value : undefined;
  }
  return value;
}

/**
 * A value fit to leave the evaluator: a callback value is its raw self, a namespace what it reads as
 * whole — `undefined` for all but a host contract's.
 */
function settle(value: unknown): unknown {
  const read = readValue(value);
  if (!isNamespace(read)) return read;
  return RAW in read ? read[RAW] : read.whole;
}

function readProperty(object: unknown, property: string): unknown {
  if (DENIED_PROPERTIES.has(property)) return undefined;
  if (isNamespace(object)) return object.get(property);
  const base = readValue(object);
  if (isNamespace(base)) return base.get(property);
  if (base === null || base === undefined) return undefined;
  if (typeof base === 'string') return property === 'length' ? base.length : undefined;
  if (typeof base !== 'object') return undefined;
  return readValue(readField(base, property));
}

/**
 * `a[b]` — the same read as `a.b`, with the name computed.
 *
 * `readValue` rather than `settle`, and that is the whole of the difference between working and
 * not. `settle` answers with a value *fit to leave the evaluator*, which turns a namespace into
 * `undefined` — so a keyed lookup written as a namespace was reachable through `a.b` and invisible
 * through `a[b]`, for no reason anybody chose. `readProperty` below already knows what to do with
 * one; it was never being handed it.
 *
 * A store keying its answers by an id it cannot enumerate — `modules.transcribe.interpretationFor[<call>]`
 * — has no other shape available: a plain object cannot hold every id, and a `Proxy` fails the
 * `property in base` guard that `readProperty` applies for prototype safety.
 */
function readIndex(object: unknown, index: unknown): unknown {
  const base = readValue(object);
  if (base === null || base === undefined) return undefined;
  if (typeof index === 'number') {
    if (Array.isArray(base)) return readValue(base[index]);
    if (typeof base === 'string') return base[index];
    return undefined;
  }
  return readProperty(base, String(index));
}

/** A decimal numeral, the whole of the text: what a route parameter holding a number looks like. */
const NUMERAL = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;

/**
 * The number a value reads as, or undefined when it is not one.
 *
 * A finite number is itself, and so is text that is wholly a decimal numeral — route parameters and
 * form fields arrive as text, so '3' < '10' has to be the numbers. Nothing else is a number: not
 * an absent value, not a boolean, not empty or padded text, and not a list or an object, which
 * JavaScript would read through their text ([5] as 5) and no other language would.
 */
export function numberOf(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'string' && NUMERAL.test(value)) {
    const n = Number(value);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

/** A value as arithmetic reads it: what is not a number is 0, as a missing operand is. */
export const toNumber = (value: unknown): number => numberOf(value) ?? 0;

/**
 * `<`, `<=`, `>`, `>=`: numbers compared as numbers when both sides read as one, text by Unicode
 * code point when both are text, and false for anything else — an absent side, a list, a mixed
 * pair — as a where-object's range is.
 */
function compare(left: unknown, right: unknown, holds: (order: number) => boolean): boolean {
  const a = numberOf(left);
  const b = numberOf(right);
  if (a !== undefined && b !== undefined) return holds(a - b);
  if (typeof left === 'string' && typeof right === 'string') return holds(compareCodePoints(left, right));
  return false;
}

/**
 * Text compared by Unicode code point, not by UTF-16 unit and not by locale. The two differ only
 * past U+FFFF, but an order every implementation agrees on has to say which, and code points are
 * what a language without JavaScript's string representation sees. `sortBy` orders by it too.
 */
export function compareCodePoints(a: string, b: string): number {
  const left = Array.from(a);
  const right = Array.from(b);
  const length = Math.min(left.length, right.length);
  for (let i = 0; i < length; i++) {
    const diff = left[i].codePointAt(0)! - right[i].codePointAt(0)!;
    if (diff !== 0) return diff;
  }
  return left.length - right.length;
}

/**
 * A number the language hands back: never `-0`.
 *
 * JavaScript keeps a sign on zero (`0 * -1`, `-0`, `-1 % 1`). It prints as `0` and equals `0`,
 * but divides into `-Infinity` and survives into a host that tells the two apart, and another
 * implementation would have to reproduce IEEE's sign rules to agree on a value no template means.
 * So every number arithmetic produces, here and in the function library, is plain zero instead.
 */
export const plainZero = (n: number): number => (n === 0 ? 0 : n);

export function evaluateExpression(expr: Expr, env: EvaluationEnv): unknown {
  return settle(evaluate(expr, env, new Map()));
}

function evaluate(expr: Expr, env: EvaluationEnv, scope: Map<string, unknown>): unknown {
  switch (expr.kind) {
    case 'literal':
      return expr.value;

    case 'template':
      return expr.parts
        .map((part) => {
          if (typeof part === 'string') return part;
          return asText(settle(evaluate(part, env, scope)));
        })
        .join('');

    case 'ident': {
      if (scope.has(expr.name)) return scope.get(expr.name);
      const { bound, value } = env.root(expr.name);
      return bound ? value : undefined;
    }

    case 'member':
      return readProperty(evaluate(expr.object, env, scope), expr.property);

    case 'index':
      return readIndex(evaluate(expr.object, env, scope), settle(evaluate(expr.index, env, scope)));

    case 'unary': {
      const operand = settle(evaluate(expr.operand, env, scope));
      // An absent operand is 0, as it is to binary arithmetic (`missing * 2` is 0), so `-missing` is 0.
      return expr.op === '!' ? !operand : plainZero(-toNumber(operand));
    }

    case 'logical': {
      /*
        `&&` and `||` answer with a boolean, not with an operand as JavaScript does. They are the
        connectives `$and`/`$or` were, and those returned booleans — a `disabled` bound to
        `local.busy || local.error` must be `true`, not the error string. The value-picking idiom
        JavaScript's `||` is used for is `??`, which is here for exactly that.
      */
      const left = settle(evaluate(expr.left, env, scope));
      switch (expr.op) {
        case '&&':
          return left ? !!settle(evaluate(expr.right, env, scope)) : false;
        case '||':
          return left ? true : !!settle(evaluate(expr.right, env, scope));
        case '??':
          return left ?? settle(evaluate(expr.right, env, scope));
        default:
          return undefined;
      }
    }

    case 'binary': {
      const left = settle(evaluate(expr.left, env, scope));
      const right = settle(evaluate(expr.right, env, scope));
      switch (expr.op) {
        case '==':
          return left === right;
        case '!=':
          return left !== right;
        case '<':
          return compare(left, right, (order) => order < 0);
        case '>':
          return compare(left, right, (order) => order > 0);
        case '<=':
          return compare(left, right, (order) => order <= 0);
        case '>=':
          return compare(left, right, (order) => order >= 0);
        case 'in':
          return Array.isArray(right) && right.includes(left);
        case '+':
          if (typeof left === 'string' || typeof right === 'string') return asText(left) + asText(right);
          return plainZero(toNumber(left) + toNumber(right));
        case '-':
          return plainZero(toNumber(left) - toNumber(right));
        case '*':
          return plainZero(toNumber(left) * toNumber(right));
        // Division and remainder by zero are 0, not Infinity or NaN: expressions are total, and a
        // count divided by an empty list's length is a label that says 0, not one that says NaN.
        case '/': {
          const divisor = toNumber(right);
          return divisor === 0 ? 0 : plainZero(toNumber(left) / divisor);
        }
        case '%': {
          const divisor = toNumber(right);
          return divisor === 0 ? 0 : plainZero(toNumber(left) % divisor);
        }
        default:
          return undefined;
      }
    }

    case 'conditional':
      return settle(evaluate(expr.test, env, scope))
        ? evaluate(expr.consequent, env, scope)
        : evaluate(expr.alternate, env, scope);

    case 'call': {
      const args = expr.args.map((arg) => settle(evaluate(arg, env, scope)));
      if (expr.receiver) args.unshift(settle(evaluate(expr.receiver, env, scope)));
      return env.call(expr.callee, args);
    }

    case 'macro': {
      const receiver = settle(evaluate(expr.receiver, env, scope));
      const bind = (value: unknown): Map<string, unknown> => new Map(scope).set(expr.variable, value);
      const body = (value: unknown): unknown => settle(evaluate(expr.body, env, bind(value)));

      if (!Array.isArray(receiver)) {
        switch (expr.name) {
          case 'map':
            // The operator `$map` mapped a lone object as one row and nothing as none; kept.
            return receiver && typeof receiver === 'object' ? body(receiver) : [];
          case 'filter':
            return [];
          case 'find':
            return undefined;
          case 'exists':
            return false;
          case 'all':
            return true;
          default:
            return undefined;
        }
      }
      switch (expr.name) {
        case 'filter':
          return receiver.filter((entry) => !!body(readValue(entry)));
        case 'map':
          return receiver.map((entry) => body(readValue(entry)));
        case 'find':
          return receiver.find((entry) => !!body(readValue(entry)));
        case 'exists':
          return receiver.some((entry) => !!body(readValue(entry)));
        case 'all':
          return receiver.every((entry) => !!body(readValue(entry)));
        default:
          return undefined;
      }
    }

    case 'list':
      return expr.elements.map((element) => settle(evaluate(element, env, scope)));

    case 'object': {
      const out: Record<string, unknown> = {};
      for (const entry of expr.entries) out[entry.key] = settle(evaluate(entry.value, env, scope));
      return out;
    }

    default:
      return undefined;
  }
}
