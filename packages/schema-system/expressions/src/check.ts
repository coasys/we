/**
 * Static checking — the reason to have a grammar at all.
 *
 * `{ $store: 'spaceStore.membrs' }` renders `undefined` in silence. An expression is checked
 * against what the template can actually see: which stores exist and what members they have (from
 * the generated context), which `local` fields the enclosing `$localState`/`$queries` declared,
 * which names `$each` and friends bound, and which functions the library provides. A wrong name is
 * reported with the column it sits at and the nearest right one — the feedback an LLM authoring loop
 * turns into a fix on the next attempt, where "resolved to nothing" turned into a bug report.
 */
import type { Expr, Span } from './ast';
import { CALL_TIME_ROOTS, referencedPaths, walkExpr, WELL_KNOWN_ROOTS } from './ast';
import { arityOf, CORE_FUNCTIONS, getFunction, listFunctions } from './functions';

export interface ExpressionScope {
  /** Store names a schema may address. */
  storeNames: ReadonlySet<string>;
  /**
   * Of those, the ones a schema may also read whole: a host contract's namespace, which reads true
   * where the host provides the contract and no value where it does not — how a template gates what
   * it does with a contract it lists as optional. Any other store read whole is an error.
   */
  wholeNamespaces?: ReadonlySet<string>;
  /** Known members per store. A store absent here has an open member set (a module store, say). */
  storeMembers: ReadonlyMap<string, ReadonlySet<string>>;
  /**
   * Members a host keeps in a store but a template reaches only under another name, by the store
   * path — a host contract's member, `routeStore.params` → `navigation.params`. Named under the
   * store, the member is absent, so it is an error that says what to write.
   */
  movedMembers?: ReadonlyMap<string, string>;
  /** Fields `local.*` may name, or null when the scope is not knowable (a fragment judged alone). */
  locals: ReadonlySet<string> | null;
  /** Names bound by the enclosing nodes — `$each`'s `as`, `$agent`'s `as` — beyond the well-known set. */
  contextNames: ReadonlySet<string>;
  /**
   * Whether an unknown root is an error. False for a fragment, whose iteration variables and
   * locals are supplied by whatever composes it.
   */
  strict: boolean;
  /** Functions the host registers beyond the built-in library — the `$sources` names. */
  hostFunctions?: ReadonlySet<string>;
  /**
   * The public members of each feature module's store, by module id — `modules.<id>.<member>`.
   *
   * Absent when the context carries no module catalogue, in which case `modules.*` is admitted
   * unchecked as it always was: which modules exist is a property of a deployment's seed. Present,
   * an unknown module id or member is an error, with the nearest right one.
   */
  moduleMembers?: ReadonlyMap<string, ReadonlySet<string> | null>;
  /**
   * Which functions an expression may call. `'all'`, the default, is every registered function and
   * every `hostFunctions` name. `'core'` is the core library alone (`CORE_FUNCTIONS`): an expression
   * that has to mean the same on every host — a declared operation — cannot call what only one host
   * provides, so a host function is an error there however it was registered.
   */
  functions?: 'all' | 'core';
}

export interface ExpressionIssue {
  message: string;
  severity: 'error' | 'warning';
  span: Span;
}

/**
 * What a template is told when it names a member under a store that holds it but does not expose it
 * there — a host contract's member, written under its contract's namespace only.
 */
export function movedMessage(written: string, name: string): string {
  return `${written} is not reachable under its store: it is a contract member, written ${name}`;
}

export function checkExpression(expr: Expr, scope: ExpressionScope): ExpressionIssue[] {
  const issues: ExpressionIssue[] = [];

  for (const { root, path, span } of referencedPaths(expr)) {
    if (root === 'local') {
      if (path.length === 0) {
        issues.push({ message: '"local" is a namespace — name a field: local.<name>', severity: 'error', span });
        continue;
      }
      if (scope.locals === null) continue;
      const [field] = path;
      if (!scope.locals.has(field)) {
        const hint = suggest(field, scope.locals);
        issues.push({
          message: `local.${field} is not declared in $localState or $queries here${hint ? ` — did you mean local.${hint}?` : ''}`,
          severity: 'error',
          span,
        });
      }
      continue;
    }

    // A name the enclosing nodes bound wins over a store of the same name, as it does at runtime —
    // `$each … as: 'record'` over a list of rows makes `record.title` the row's field, not a member
    // of the `record` pseudo-store.
    //
    // This used to read `as: 'model'` over the AI models, which was the same rule demonstrated on a
    // genuine collision: `model` meant both an LLM and a WE type. That is what the entity/record
    // naming settled — the shadowing rule stays, the ambiguity it was illustrating does not.
    if (scope.contextNames.has(root)) {
      /*
        A bound name that is also a store or a namespace hides it below the node that bound it —
        `$each … as: 'layout'` over a list of layouts, then `layout.collapsedLanes`, reads the row's
        own field and finds nothing. Said only where the member read is one the hidden name has, so
        a row's own fields (`layout.name`) pass.
      */
      const [member] = path;
      if (member !== undefined && scope.storeNames.has(root) && scope.storeMembers.get(root)?.has(member)) {
        issues.push({
          message: `"${root}" here is the name an enclosing node bound, so ${root}.${member} reads its field rather than ${root}.${member} of the host — bind it under another name to reach both`,
          severity: 'warning',
          span,
        });
      }
      continue;
    }

    /*
      `modules.<id>.<member>` — a feature module's store, one segment deeper than a host store's.

      The bare `modules.<id>` read is the documented way to depend on an optional module and is
      always allowed; `modules` alone is a namespace and never a value. With a catalogue, the id and
      the member are both checked — a member the module did not mark public is as unknown as one it
      never had, since a space template cannot reach either.
    */
    if (root === 'modules' && scope.moduleMembers) {
      if (path.length === 0) {
        issues.push({ message: '"modules" is a namespace — name a module: modules.<id>', severity: 'error', span });
        continue;
      }
      const [id, member] = path;
      const members = scope.moduleMembers.get(id);
      if (members === undefined) {
        const hint = suggest(id, scope.moduleMembers.keys());
        issues.push({
          message: `Unknown module "${id}"${hint ? ` — did you mean modules.${hint}?` : ''}. This deployment ships: ${[...scope.moduleMembers.keys()].join(', ')}`,
          severity: 'error',
          span,
        });
        continue;
      }
      // `null` is a module judging its own chrome, which sees every member — see `withOwnModule`.
      if (members !== null && member !== undefined && !members.has(member)) {
        const hint = suggest(member, members);
        issues.push({
          message: `Unknown member "${member}" on modules.${id}${hint ? ` — did you mean modules.${id}.${hint}?` : ''}. A module's store is private unless it marks a member public`,
          severity: 'error',
          span,
        });
      }
      continue;
    }

    // A namespace one segment deeper (`weApp.session`) is checked as a store of its own.
    const deeper = path.length > 0 && scope.storeNames.has(`${root}.${path[0]}`);
    if (deeper) {
      const name = `${root}.${path[0]}`;
      const member = path[1];
      if (member === undefined) continue;
      const members = scope.storeMembers.get(name);
      if (members && !members.has(member)) {
        const hint = suggest(member, members);
        issues.push({
          message: `Unknown member "${member}" on ${name}${hint ? ` — did you mean ${name}.${hint}?` : ''}`,
          severity: 'error',
          span,
        });
      }
      continue;
    }

    if (scope.storeNames.has(root)) {
      if (path.length === 0) {
        if (scope.wholeNamespaces?.has(root)) continue;
        issues.push({
          message: `"${root}" is a store, not a value — name a member: ${root}.<member>`,
          severity: 'error',
          span,
        });
        continue;
      }
      const moved = scope.movedMembers?.get(`${root}.${path[0]}`);
      if (moved) {
        issues.push({ message: movedMessage(`${root}.${path[0]}`, moved), severity: 'error', span });
        continue;
      }
      const members = scope.storeMembers.get(root);
      if (members && !members.has(path[0])) {
        const hint = suggest(path[0], members);
        // A root over namespaces (`weApp`, whose members are its areas) is generated from what the
        // host offers, so an area it does not list is not there; a plain store's list may lag.
        const namespaceRoot = [...scope.storeNames].some((name) => name.startsWith(`${root}.`));
        issues.push({
          message: `Unknown member "${path[0]}" on ${root}${hint ? ` — did you mean ${root}.${hint}?` : ''}`,
          severity: namespaceRoot ? 'error' : 'warning',
          span,
        });
      }
      continue;
    }

    if (WELL_KNOWN_ROOTS.has(root) || scope.contextNames.has(root)) continue;

    // A name spelled like a store is a store, whatever composes the fragment: nothing binds a
    // `fooStore` through `as`, so an unknown one is wrong even where other roots are unknowable.
    if (/Store$/.test(root)) {
      const hint = suggest(root, scope.storeNames);
      issues.push({
        message: `Unknown store "${root}"${hint ? ` — did you mean "${hint}"?` : ''}`,
        severity: 'error',
        span,
      });
      continue;
    }

    if (scope.strict) {
      const candidates = new Set([...scope.storeNames, ...scope.contextNames, ...WELL_KNOWN_ROOTS]);
      const hint = suggest(root, candidates);
      issues.push({
        message: `Unknown name "${root}"${hint ? ` — did you mean "${hint}"?` : ''}. A reference starts from a store, local, a name bound by $each, or one of ${[...WELL_KNOWN_ROOTS].join(', ')}`,
        severity: 'error',
        span,
      });
    }
  }

  walkExpr(expr, (node) => {
    if (node.kind === 'logical' && node.op !== '??') {
      /*
        `&&` and `||` answer true or false, never one of their sides — on purpose, so a condition is
        always a boolean. The cost is the JavaScript habit: `label || 'Untitled'` reads as a fallback
        and renders "true". It typechecks, validates and draws, so nothing said so; a globe timeline
        showed "true" where its date belonged. Text or a number beside one is never what was meant.
      */
      const literal = [node.left, node.right].find(isValueLiteral);
      if (literal) {
        issues.push({
          message:
            node.op === '||'
              ? `"${node.op}" answers true or false, never one of its sides, so this is never the text beside it. For a fallback write "a ? a : 'text'" (or "a ?? 'text'" when a is absent rather than empty)`
              : `"${node.op}" answers true or false, never one of its sides, so this is never the text beside it. For a value shown only when a condition holds, write "condition ? 'text' : ''"`,
          severity: 'warning',
          span: node.span,
        });
      }
      return;
    }
    if (node.kind !== 'call') return;
    const coreOnly = scope.functions === 'core';
    const spec = coreOnly && !CORE_FUNCTIONS.has(node.callee) ? undefined : getFunction(node.callee);
    const given = node.args.length + (node.receiver ? 1 : 0);
    if (!spec) {
      if (coreOnly) {
        const hint = suggest(node.callee, CORE_FUNCTIONS);
        issues.push({
          message: `"${node.callee}" is not a core function${hint ? ` — did you mean ${hint}()?` : ''}. Only the core library is callable here, because a function one host provides means nothing on another`,
          severity: 'error',
          span: node.span,
        });
        return;
      }
      if (scope.hostFunctions?.has(node.callee)) return;
      const hint = suggest(node.callee, [...listFunctions().map((fn) => fn.name), ...(scope.hostFunctions ?? [])]);
      issues.push({
        message: `"${node.callee}" is not a built-in function${hint ? ` — did you mean ${hint}()?` : ''}${
          scope.hostFunctions ? '' : '. It must be one the host registers as a source'
        }`,
        severity: scope.hostFunctions ? 'error' : 'warning',
        span: node.span,
      });
      return;
    }
    // A function whose first argument names a field, as a string; it has to be one the scope declares.
    if (spec.namesLocal && scope.locals !== null) {
      const [field] = node.args;
      if (field?.kind === 'literal' && typeof field.value === 'string' && !scope.locals.has(field.value)) {
        const hint = suggest(field.value, scope.locals);
        issues.push({
          message: `${node.callee}('${field.value}') names a field $localState does not declare here${hint ? ` — did you mean '${hint}'?` : ''}`,
          severity: 'error',
          span: node.span,
        });
      }
    }
    const [min, max] = arityOf(spec);
    if (given < min || given > max) {
      const expected = max === Infinity ? `at least ${min}` : min === max ? `${min}` : `${min}–${max}`;
      issues.push({
        message: `${spec.name}(${spec.params.join(', ')}) takes ${expected} argument${min === 1 && max === 1 ? '' : 's'}, given ${given}`,
        severity: 'error',
        span: node.span,
      });
    }
  });

  return issues;
}

/**
 * A value written out — text, a number, a list or an object — as opposed to a boolean, `null` or
 * anything computed. Beside `&&` or `||` it can only have been meant as the result.
 */
function isValueLiteral(expr: Expr): boolean {
  if (expr.kind === 'literal') return typeof expr.value === 'string' || typeof expr.value === 'number';
  return expr.kind === 'template' || expr.kind === 'list' || expr.kind === 'object';
}

/** Whether the expression reads a name that only exists once a callback has fired. */
export function isCallTime(expr: Expr): boolean {
  for (const { root } of referencedPaths(expr)) if (CALL_TIME_ROOTS.has(root)) return true;
  return false;
}

function levenshtein(a: string, b: string): number {
  const rows = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) rows[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      rows[i][j] =
        a[i - 1] === b[j - 1] ? rows[i - 1][j - 1] : 1 + Math.min(rows[i - 1][j], rows[i][j - 1], rows[i - 1][j - 1]);
    }
  }
  return rows[a.length][b.length];
}

/** The nearest known name within an edit distance of three, or undefined. */
export function suggest(name: string, known: Iterable<string>): string | undefined {
  let best: string | undefined;
  let bestDistance = 4;
  for (const candidate of known) {
    const distance = levenshtein(name.toLowerCase(), candidate.toLowerCase());
    if (distance < bestDistance) {
      bestDistance = distance;
      best = candidate;
    }
  }
  return best;
}
