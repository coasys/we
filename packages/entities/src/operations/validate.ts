/**
 * The static checks a manifest's operations must pass before anything runs them.
 *
 * Structure is the manifest schema's (`operationsSchema` in `@we/backend-shared`); this is what it
 * cannot see: whether every name an expression reads is bound where it reads it, whether every
 * entity, field and relation exists, whether every call resolves and the calls form no cycle. Each
 * issue carries a path to the step (`operations.vote.steps.2.forEach.steps.0.create.fields.text`), so
 * an author — or a language model writing one — can fix the exact place.
 *
 * Here rather than in `validateManifest` because it needs the expression language, which the backend
 * contract cannot depend on. Whoever validates a manifest that may carry operations calls both: the
 * bundle judge does, and so does this package's own test of its core operations.
 */
import {
  agreementCovered,
  agreementProblems,
  agreementRule,
  type ConsensusRule,
  type EntityManifest,
  type EntitySchema,
  inCategory,
  type ManifestError,
  OPERATION_CATEGORIES,
  type OperationCategory,
  type OperationDefinition,
  type OperationStep,
  type PropertySchema,
  type RelationSchema,
} from '@we/backend-shared';
import { checkExpression, EXPRESSION_KEYWORDS, parseExpression, referencedRoots } from '@we/expressions';

import { isProtectedEntity } from '../entityRegistry';
import { notLeafReason } from './inverse';
import {
  expressionsIn,
  INVOCATION_NAMES,
  isExpressionToken,
  isPlainObject,
  MAX_FOREACH_DEPTH,
  stepParts,
} from './values';

export type OperationIssue = ManifestError;

export interface ValidateOperationsOptions {
  /** The namespace these operations run under, so a call to `<namespace>.<name>` finds its sibling. */
  namespace?: string;
  /**
   * Entities declared elsewhere that these operations may read and write — WE's core vocabulary
   * for a module's or a bundle's manifest, a bundle's other record types.
   */
  external?: EntityManifest | EntityManifest['entities'];
  /** Operations in other namespaces, by qualified name — what a call outside this manifest reaches. */
  operations?: (qualifiedName: string) => OperationDefinition | undefined;
}

/** Fields every record has, whatever its entity declares. Readable, never written. */
const RECORD_METADATA = new Set(['id', 'author', 'createdAt', 'updatedAt', 'timestamp']);
const WHERE_COMBINATORS = new Set(['OR', 'AND', 'NOT']);

interface EntityView {
  properties: Record<string, PropertySchema>;
  relations: Record<string, RelationSchema>;
  abstract: boolean;
}

export function validateOperations(manifest: EntityManifest, opts: ValidateOperationsOptions = {}): OperationIssue[] {
  const issues: OperationIssue[] = [];
  const operations = manifest.operations ?? {};
  const external =
    opts.external && 'entities' in opts.external && isPlainObject(opts.external.entities)
      ? (opts.external as EntityManifest).entities
      : ((opts.external ?? {}) as Record<string, EntitySchema>);
  const declared = (name: string): EntitySchema | undefined => manifest.entities[name] ?? external[name];

  /** An entity with what it inherits, or undefined when nothing declares it. */
  const views = new Map<string, EntityView | undefined>();
  const view = (name: string): EntityView | undefined => {
    if (views.has(name)) return views.get(name);
    views.set(name, undefined);
    const own = declared(name);
    if (!own) return undefined;
    const base = own.extends ? view(own.extends) : undefined;
    const result: EntityView = {
      properties: { ...base?.properties, ...own.properties },
      relations: { ...base?.relations, ...own.relations },
      abstract: Boolean(own.abstract),
    };
    views.set(name, result);
    return result;
  };
  const entityNames = () => [...new Set([...Object.keys(manifest.entities), ...Object.keys(external)])];

  const lookup = (qualified: string): OperationDefinition | undefined => {
    const [namespace, name] = splitName(qualified);
    if (opts.namespace !== undefined && namespace === opts.namespace) return operations[name];
    return opts.operations?.(qualified);
  };

  /** Every entity in view, inherited fields kept where they are declared. */
  const inView = () => Object.fromEntries(entityNames().map((name) => [name, declared(name)!]));
  const allOperations = () => [
    ...Object.values(operations),
    ...Object.values(operations)
      .flatMap((op) => callsOf(op))
      .map((name) => lookup(name))
      .filter((op): op is OperationDefinition => !!op),
  ];

  for (const [opName, op] of Object.entries(operations)) {
    const base = `operations.${opName}`;
    const issue = (path: string, message: string) => issues.push({ path, message });

    /**
     * An `inverse` create or delete names one entity, and a leaf: one nothing typed points at and that
     * holds no records, so an undo making it again leaves nothing pointing at nothing.
     */
    const leaf = (body: Record<string, unknown>, path: string) => {
      if (typeof body.entity !== 'string') {
        issue(path, 'an undo makes or deletes one known entity; this step’s entity is chosen when it runs');
        return;
      }
      if (!view(body.entity)) return;
      const reason = notLeafReason(body.entity, inView(), allOperations());
      if (reason) issue(path, `${body.entity} cannot be made again by an undo: ${reason}`);
    };

    const params = Object.keys(op.params ?? {});
    /** A word the expression language reads as itself can name nothing an expression reads. */
    const keyword = (word: string, path: string, what: string) => {
      if (EXPRESSION_KEYWORDS.has(word))
        issue(
          path,
          `"${word}" is ${word === 'in' ? 'an operator' : 'a literal'} in an expression, so no expression could read ${what} by that name — name it something else`,
        );
    };

    for (const param of params) {
      if (INVOCATION_NAMES.includes(param))
        issue(`${base}.params.${param}`, `"${param}" is bound for every operation, so a param cannot take the name`);
      keyword(param, `${base}.params.${param}`, 'a param');
    }

    /*
      Needing agreement, it runs as a workflow's completion when the agreement holds, so it reads only
      the closed list: what the record it is on reaches, and the ids its args name.
    */
    if (op.agreement !== undefined) {
      for (const problem of agreementProblems(op, base)) issue(`${base}.agreement`, problem);
      if (op.agreement.on && !view(op.agreement.on.entity))
        issue(`${base}.agreement.on.entity`, `unknown entity "${op.agreement.on.entity}"`);
      const self = `${opts.namespace ?? 'this'}.${opName}`;
      for (const problem of completionProblems(
        { call: self },
        (q) => (q === self ? op : lookup(q)),
        agreementRule(op.agreement),
      ))
        issue(`${base}.agreement`, problem);
    }

    /** Check every expression in a value against the names bound where it sits. */
    const checkValue = (value: unknown, scope: ReadonlySet<string>, path: string) => {
      for (const found of expressionsIn(value, path)) {
        let expr;
        try {
          expr = parseExpression(found.source);
        } catch (error) {
          issue(found.path, `does not parse: ${error instanceof Error ? error.message : String(error)}`);
          continue;
        }
        for (const root of referencedRoots(expr)) {
          if (!scope.has(root))
            issue(
              found.path,
              `"${root}" is not bound here — an operation reads its params, invoker, invokedAt and what earlier steps named`,
            );
        }
        const checked = checkExpression(expr, {
          storeNames: new Set(),
          storeMembers: new Map(),
          locals: null,
          contextNames: scope,
          strict: false,
          functions: 'core',
        });
        for (const problem of checked) if (problem.severity === 'error') issue(found.path, problem.message);
      }
    };

    const knownEntity = (name: string, path: string, write: boolean): EntityView | undefined => {
      const found = view(name);
      if (!found) {
        issue(path, `unknown entity "${name}"`);
        return undefined;
      }
      if (write && isProtectedEntity(name))
        issue(path, `an operation may not write ${name} — who may write what is never changed by one`);
      return found;
    };

    const checkFieldNames = (entity: string, target: EntityView, fields: unknown, path: string) => {
      if (!isPlainObject(fields) || isExpressionToken(fields)) return;
      for (const field of Object.keys(fields)) {
        if (field === 'id')
          issue(`${path}.id`, 'a record’s id is not a field — an operation’s creates are named for it');
        else if (!(field in target.properties) && !(field in target.relations))
          issue(`${path}.${field}`, `${entity} has no field "${field}"`);
      }
    };

    const checkRelation = (entity: string, target: EntityView, relation: string, path: string) => {
      const rel = target.relations[relation];
      if (!rel) issue(path, `${entity} has no relation "${relation}"`);
      else if (rel.cardinality !== 'many')
        issue(path, `"${relation}" holds one record; a to-one relation is written as a field, not linked`);
    };

    const checkWhere = (entity: string, target: EntityView, where: unknown, path: string) => {
      if (!isPlainObject(where)) return;
      for (const [key, clause] of Object.entries(where)) {
        if (WHERE_COMBINATORS.has(key)) {
          const nested = Array.isArray(clause) ? clause : [clause];
          nested.forEach((entry, index) =>
            checkWhere(entity, target, entry, Array.isArray(clause) ? `${path}.${key}.${index}` : `${path}.${key}`),
          );
          continue;
        }
        if (RECORD_METADATA.has(key) || key in target.properties) continue;
        const rel = target.relations[key];
        if (!rel) {
          issue(`${path}.${key}`, `${entity} has no field "${key}"`);
          continue;
        }
        // A quantifier asks about linked records; its clause is judged against the target where typed.
        if (isPlainObject(clause) && !isExpressionToken(clause) && rel.target) {
          const inner = view(rel.target);
          for (const quantifier of ['some', 'none'])
            if (inner && quantifier in clause)
              checkWhere(rel.target, inner, clause[quantifier], `${path}.${key}.${quantifier}`);
        }
      }
    };

    /*
      The entities a write may reach, each with the path an issue about it points at. A
      named entity is itself; one chosen by expression is what its `oneOf` lists, a category there
      standing for every entity in view that is in it. A module may bring more members later, which
      the runner admits when it runs; what can be checked here is the ones already known. `any` is
      left out of the expansion: it is every record type a dataset holds, a community's own among
      them, so no entity in view stands for it, and its fields and relations are the backend's to
      judge when the step runs.
    */
    const chosenEntities = (
      body: Record<string, unknown>,
      scope: ReadonlySet<string>,
      bp: string,
    ): { entities: { entity: string; path: string }[]; categories: boolean } => {
      const oneOf = body.oneOf as unknown[] | undefined;
      if (!isExpressionToken(body.entity)) {
        if (oneOf) issue(`${bp}.oneOf`, '"oneOf" constrains an entity chosen by expression; this one is named');
        return { entities: [{ entity: body.entity as string, path: `${bp}.entity` }], categories: false };
      }
      checkValue(body.entity, scope, `${bp}.entity`);
      if (!oneOf?.length) {
        issue(`${bp}.oneOf`, 'an entity chosen by expression must list what it may be in "oneOf"');
        return { entities: [], categories: false };
      }
      const entities: { entity: string; path: string }[] = [];
      let categories = false;
      oneOf.forEach((entry, i) => {
        if (typeof entry === 'string') {
          entities.push({ entity: entry, path: `${bp}.oneOf.${i}` });
          return;
        }
        const category = isPlainObject(entry) ? entry.category : undefined;
        if (!(OPERATION_CATEGORIES as readonly unknown[]).includes(category)) {
          issue(
            `${bp}.oneOf.${i}`,
            `"${String(category)}" is not a category — an entry is an entity's name or one of ${OPERATION_CATEGORIES.map((c) => `{ "category": "${c}" }`).join(', ')}`,
          );
          return;
        }
        categories = true;
        if (category === 'any') return;
        for (const name of entityNames()) {
          const schema = declared(name);
          if (schema && inCategory(schema, category as OperationCategory))
            entities.push({ entity: name, path: `${bp}.oneOf.${i}` });
        }
      });
      return { entities, categories };
    };

    const walk = (steps: OperationStep[], outer: ReadonlySet<string>, path: string, depth: number) => {
      const scope = new Set(outer);
      steps.forEach((step, index) => {
        const at = `${path}.${index}`;
        const { verb, body } = stepParts(step);
        const bp = `${at}.${verb}`;
        if (step.when !== undefined) checkValue(step.when, scope, `${at}.when`);

        switch (verb) {
          case 'find': {
            const entity = body.entity as string;
            const target = knownEntity(entity, `${bp}.entity`, false);
            checkValue(body.where, scope, `${bp}.where`);
            checkValue(body.limit, scope, `${bp}.limit`);
            if (target) {
              checkWhere(entity, target, body.where, `${bp}.where`);
              for (const key of Object.keys((body.order as object | undefined) ?? {}))
                if (!RECORD_METADATA.has(key) && !(key in target.properties))
                  issue(`${bp}.order.${key}`, `${entity} has no field "${key}" to order by`);
            }
            const scopeRef = body.scope as { anchor: string; via: string; anchorId: unknown } | undefined;
            if (scopeRef) {
              checkValue(scopeRef.anchorId, scope, `${bp}.scope.anchorId`);
              const anchor = knownEntity(scopeRef.anchor, `${bp}.scope.anchor`, false);
              if (anchor && !anchor.relations[scopeRef.via])
                issue(`${bp}.scope.via`, `${scopeRef.anchor} has no relation "${scopeRef.via}"`);
            }
            break;
          }
          case 'create': {
            const fields = body.fields;
            checkValue(fields, scope, `${bp}.fields`);
            const { entities, categories } = chosenEntities(body, scope, bp);
            if (categories && isPlainObject(fields) && !isExpressionToken(fields))
              issue(
                `${bp}.fields`,
                'a create whose entity may be any of a category takes its fields as one expression — what is in the category is not all known here',
              );
            entities.forEach(({ entity, path: entityPath }) => {
              const target = knownEntity(entity, entityPath, true);
              if (!target) return;
              if (target.abstract) issue(`${bp}.entity`, `${entity} is abstract — nothing is ever one`);
              checkFieldNames(entity, target, fields, `${bp}.fields`);
              if (isPlainObject(fields) && !isExpressionToken(fields)) {
                for (const [prop, spec] of Object.entries(target.properties))
                  if (spec.required && spec.default === undefined && !(prop in fields))
                    issue(`${bp}.fields`, `${entity} requires "${prop}", which this create does not give`);
              }
            });
            /*
              An identity is a fact about one entity's records, so it is declared on a create of a
              named entity, over fields that entity holds one value of — its properties and to-one
              relations — each given by the create, since a field it leaves absent could not key it.
            */
            const identity = body.identity as string[] | undefined;
            if (identity) {
              if (isExpressionToken(body.entity))
                issue(
                  `${bp}.identity`,
                  'an identity keys one entity’s records; this create’s entity is chosen when it runs',
                );
              if (new Set(identity).size !== identity.length)
                issue(`${bp}.identity`, 'an identity names each field once');
              const target = typeof body.entity === 'string' ? view(body.entity) : undefined;
              identity.forEach((field, i) => {
                if (!target) return;
                const single = field in target.properties || target.relations[field]?.cardinality === 'one';
                if (!single)
                  issue(`${bp}.identity.${i}`, `${String(body.entity)} has no property or to-one relation "${field}"`);
                else if (isPlainObject(fields) && !isExpressionToken(fields) && !(field in fields))
                  issue(`${bp}.identity.${i}`, `"${field}" is the record’s identity, and this create does not give it`);
              });
            }
            if (body.inverse) leaf(body, `${bp}.inverse`);
            const parent = body.parent as { id: unknown; relation: string; entity?: string } | undefined;
            if (parent) {
              checkValue(parent.id, scope, `${bp}.parent.id`);
              if (parent.entity) {
                const owner = knownEntity(parent.entity, `${bp}.parent.entity`, true);
                if (owner) checkRelation(parent.entity, owner, parent.relation, `${bp}.parent.relation`);
              } else if (!entityNames().some((name) => view(name)?.relations[parent.relation]))
                issue(`${bp}.parent.relation`, `no entity has a relation "${parent.relation}"`);
            }
            break;
          }
          case 'update': {
            checkValue(body.id, scope, `${bp}.id`);
            checkValue(body.fields, scope, `${bp}.fields`);
            const { entities, categories } = chosenEntities(body, scope, bp);
            const unset = (body.unset as string[] | undefined) ?? [];
            if (categories && ((isPlainObject(body.fields) && !isExpressionToken(body.fields)) || unset.length))
              issue(
                `${bp}.fields`,
                'an update whose entity may be any of a category takes its fields as one expression, and clears a field by giving it no value — what is in the category is not all known here',
              );
            entities.forEach(({ entity, path: entityPath }) => {
              const target = knownEntity(entity, entityPath, true);
              if (!target) return;
              checkFieldNames(entity, target, body.fields, `${bp}.fields`);
              for (const [i, field] of unset.entries()) {
                const spec = target.properties[field];
                if (!spec) issue(`${bp}.unset.${i}`, `${entity} has no property "${field}"`);
                else if (spec.required) issue(`${bp}.unset.${i}`, `"${field}" is required, so it cannot be cleared`);
              }
            });
            break;
          }
          case 'delete': {
            checkValue(body.id, scope, `${bp}.id`);
            const chosen = chosenEntities(body, scope, bp).entities.map(({ entity, path: entityPath }) => ({
              entity,
              target: knownEntity(entity, entityPath, true),
            }));
            const inverse = body.inverse as
              | { fields: string[]; parent?: { id: unknown; relation: string; entity?: string }; unless?: unknown }
              | undefined;
            if (inverse) {
              leaf(body, `${bp}.inverse`);
              if (inverse.parent) checkValue(inverse.parent.id, scope, `${bp}.inverse.parent.id`);
              checkValue(inverse.unless, scope, `${bp}.inverse.unless`);
              for (const { entity, target } of chosen) {
                if (!target) continue;
                inverse.fields.forEach((field, i) => {
                  if (!(field in target.properties) && !target.relations[field])
                    issue(`${bp}.inverse.fields.${i}`, `${entity} has no field "${field}" to keep`);
                });
                checkWhere(entity, target, inverse.unless, `${bp}.inverse.unless`);
              }
            }
            /*
              The delete forms that are not destructive each say why in a way the run checks; one step
              says one of them, since each is a different promise about what is lost.
            */
            const forms = ['own', 'inverse', 'duplicateOf', 'unanswered'].filter((key) => body[key] !== undefined);
            if (forms.length > 1)
              issue(bp, `a delete says one of own, inverse, duplicateOf or unanswered, not ${forms.join(' and ')}`);
            const under = body.under as { anchor: string; via: string; anchorId: unknown } | undefined;
            if (body.duplicateOf !== undefined) {
              checkValue(body.duplicateOf, scope, `${bp}.duplicateOf`);
              if (!body.same) issue(`${bp}.same`, 'a duplicate is a duplicate in named fields: give "same"');
              if (!under) issue(`${bp}.under`, 'a duplicate is one under the same parent: give "under"');
              for (const { entity, target } of chosen)
                ((body.same as string[] | undefined) ?? []).forEach((field, i) => {
                  if (target && !(field in target.properties) && !target.relations[field])
                    issue(`${bp}.same.${i}`, `${entity} has no field "${field}"`);
                });
            } else {
              if (body.same) issue(`${bp}.same`, '"same" goes with "duplicateOf"');
              if (under) issue(`${bp}.under`, '"under" goes with "duplicateOf"');
            }
            if (under) {
              checkValue(under.anchorId, scope, `${bp}.under.anchorId`);
              const anchor = knownEntity(under.anchor, `${bp}.under.anchor`, false);
              if (anchor && !anchor.relations[under.via])
                issue(`${bp}.under.via`, `${under.anchor} has no relation "${under.via}"`);
            }
            const unanswered = body.unanswered as string[] | undefined;
            if (unanswered) {
              if (typeof body.entity !== 'string')
                issue(
                  `${bp}.unanswered`,
                  'a record holding nothing is judged for one known entity; this step’s entity is chosen when it runs',
                );
              const target = typeof body.entity === 'string' ? view(body.entity) : undefined;
              if (target) {
                unanswered.forEach((relation, i) => {
                  if (target.relations[relation]?.cardinality !== 'many')
                    issue(`${bp}.unanswered.${i}`, `${String(body.entity)} has no to-many relation "${relation}"`);
                });
                const missing = Object.entries(target.relations)
                  .filter(([name, rel]) => rel.cardinality === 'many' && !unanswered.includes(name))
                  .map(([name]) => name);
                if (missing.length)
                  issue(
                    `${bp}.unanswered`,
                    `${String(body.entity)} also holds records through ${missing.join(', ')}: name every one, so the step deletes only a record holding nothing`,
                  );
              }
            }
            break;
          }
          case 'link':
          case 'unlink':
          case 'setRelation': {
            for (const key of ['id', 'target', 'targets', 'moveTo'])
              if (key in body) checkValue(body[key], scope, `${bp}.${key}`);
            // A relation an expression chooses is judged by the backend when the step runs.
            const named = typeof body.relation === 'string' ? body.relation : undefined;
            if (named === undefined) checkValue(body.relation, scope, `${bp}.relation`);
            chosenEntities(body, scope, bp).entities.forEach(({ entity, path: entityPath }) => {
              const target = knownEntity(entity, entityPath, true);
              if (target && named !== undefined) checkRelation(entity, target, named, `${bp}.relation`);
            });
            break;
          }
          case 'check': {
            checkValue(body.condition, scope, `${bp}.condition`);
            const error = body.error as string;
            if (!op.errors || !(error in op.errors))
              issue(`${bp}.error`, `"${error}" is not one of this operation's errors — declare it in "errors"`);
            break;
          }
          case 'call': {
            checkValue(body.args, scope, `${bp}.args`);
            const qualified = body.operation as string;
            const callee = lookup(qualified);
            if (!callee) {
              issue(`${bp}.operation`, `no operation "${qualified}" is known`);
              break;
            }
            if (callee.agreement)
              issue(`${bp}.operation`, `${qualified} runs once others agree to it, so no operation calls it`);
            const args = (body.args as Record<string, unknown> | undefined) ?? {};
            const calleeParams = callee.params ?? {};
            for (const key of Object.keys(args))
              if (!(key in calleeParams)) issue(`${bp}.args.${key}`, `${qualified} has no param "${key}"`);
            for (const [param, spec] of Object.entries(calleeParams))
              if (spec.required && !(param in args)) issue(`${bp}.args`, `${qualified} requires "${param}"`);
            break;
          }
          case 'forEach': {
            checkValue(body.in, scope, `${bp}.in`);
            if (depth + 1 > MAX_FOREACH_DEPTH)
              issue(bp, `forEach nests at most ${MAX_FOREACH_DEPTH} deep — pass a tree flattened instead`);
            const as = body.as as string;
            if (scope.has(as)) issue(`${bp}.as`, `"${as}" is already bound here`);
            keyword(as, `${bp}.as`, 'what a step binds');
            const inner = new Set([...scope, as]);
            if (body.key !== undefined) checkValue(body.key, inner, `${bp}.key`);
            else if (Array.isArray(body.in)) {
              body.in.forEach((item, i) => {
                if (!isPlainObject(item) || (item.id === undefined && item.key === undefined))
                  issue(`${bp}.in.${i}`, 'an item needs an "id" or a "key", or the forEach a "key" expression');
              });
            }
            walk(body.steps as OperationStep[], inner, `${bp}.steps`, depth + 1);
            break;
          }
        }

        const as = body.as as string | undefined;
        if (as !== undefined && verb !== 'forEach') {
          if (scope.has(as)) issue(`${bp}.as`, `"${as}" is already bound here`);
          keyword(as, `${bp}.as`, 'what a step binds');
          scope.add(as);
        }
      });
      return scope;
    };

    const top = walk(op.steps, new Set([...params, ...INVOCATION_NAMES]), `${base}.steps`, 0);
    if (op.returns !== undefined) checkValue(op.returns, top, `${base}.returns`);
    // A queue is chosen before anything runs, so its key reads the params and nothing else.
    if (op.serial !== undefined) {
      if (!isExpressionToken(op.serial)) issue(`${base}.serial`, 'is an expression over the params, { "$": "…" }');
      else checkValue(op.serial, new Set(params), `${base}.serial`);
    }
  }

  // The call graph, through other namespaces too, must reach no operation twice on one path.
  const qualify = (name: string) => (opts.namespace !== undefined ? `${opts.namespace}.${name}` : undefined);
  for (const opName of Object.keys(operations)) {
    const start = qualify(opName);
    const cycle = findCycle(start ?? opName, operations[opName], lookup);
    if (cycle) issues.push({ path: `operations.${opName}`, message: `calls itself: ${cycle.join(' → ')}` });
  }

  return issues;
}

/** `ns.name` split at its first dot. */
export function splitName(qualified: string): [string, string] {
  const at = qualified.indexOf('.');
  return at < 0 ? ['', qualified] : [qualified.slice(0, at), qualified.slice(at + 1)];
}

/** Every operation a definition calls, at any depth of its steps. */
export function callsOf(op: OperationDefinition): string[] {
  const found: string[] = [];
  const visit = (steps: OperationStep[]) => {
    for (const step of steps) {
      const { verb, body } = stepParts(step);
      if (verb === 'call') found.push(body.operation as string);
      if (verb === 'forEach') visit(body.steps as OperationStep[]);
    }
  };
  visit(op.steps);
  return found;
}

function findCycle(
  start: string,
  op: OperationDefinition,
  lookup: (qualified: string) => OperationDefinition | undefined,
): string[] | null {
  const path: string[] = [start];
  const done = new Set<string>();
  const visit = (current: OperationDefinition): string[] | null => {
    for (const callee of callsOf(current)) {
      if (callee === start) return [...path, callee];
      if (path.includes(callee) || done.has(callee)) continue;
      const next = lookup(callee);
      if (!next) continue;
      path.push(callee);
      const found = visit(next);
      if (found) return found;
      path.pop();
      done.add(callee);
    }
    return null;
  };
  return visit(op);
}

/**
 * What stops an operation running as a workflow's completion, as sentences — empty when nothing does.
 * A completion reads only within its closed list (the record that completed, what its relations
 * reach, what the run makes), so a `find` that is neither scoped under a record nor names its records
 * by id would read the dataset at large, and is refused here, in the operation and in every operation
 * it calls. A find that is scoped or names ids is judged again when it runs, against the records it
 * actually names. An operation that is not registered, or calls one that is not, is refused too.
 *
 * `agreed` is the rule the state asks before the completion runs (`consensusOf`). An operation that
 * needs agreement is refused unless it asks at least as much, so no workflow is a way round it; and an
 * operation calling one that needs agreement is refused whatever was agreed, since the call would fail.
 */
export function completionProblems(
  completion: { call: string; args?: Record<string, unknown> },
  lookup: (qualified: string) => OperationDefinition | undefined,
  agreed: ConsensusRule,
): string[] {
  const name = completion.call;
  const problems: string[] = [];
  // The args read the record and the move, and nothing else a completion could be handed.
  for (const { source, path } of expressionsIn(completion.args ?? {}, 'args')) {
    let roots: string[];
    try {
      roots = [...referencedRoots(parseExpression(source))];
    } catch (error) {
      problems.push(`The completion's ${path} does not parse: ${(error as Error).message}`);
      continue;
    }
    for (const root of roots)
      if (root !== 'this' && root !== 'receipt')
        problems.push(
          `The completion's ${path} reads "${root}"; it reads only "this" (the record) and "receipt" (the move).`,
        );
  }
  const seen = new Set<string>();
  const visitOp = (qualified: string, path: string) => {
    if (seen.has(qualified)) return;
    seen.add(qualified);
    const op = lookup(qualified);
    if (!op) {
      problems.push(`${path} calls "${qualified}", which is not a registered operation.`);
      return;
    }
    if (qualified === name) {
      if (!agreementCovered(op, agreed))
        problems.push(
          `needsAgreement: ${path} calls "${qualified}", which needs more agreement than entering this state asks for; ask at least as much here.`,
        );
    } else if (op.agreement)
      problems.push(
        `needsAgreement: ${path} calls "${qualified}", which runs once others agree to it, so no operation calls it.`,
      );
    const visit = (steps: OperationStep[], at: string) => {
      for (const [index, step] of steps.entries()) {
        const { verb, body } = stepParts(step);
        const here = `${at}.${index}.${verb}`;
        if (verb === 'find' && !body.scope && !(isPlainObject(body.where) && 'id' in body.where))
          problems.push(
            `${qualified} ${here} reads every ${String(body.entity)} record; a workflow's completion reads only the record it is on and what its relations reach.`,
          );
        if (verb === 'forEach') visit(body.steps as OperationStep[], `${here}.steps`);
        if (verb === 'call') visitOp(body.operation as string, `${qualified} ${here}`);
      }
    };
    visit(op.steps, 'steps');
  };
  visitOp(name, 'The completion');
  return problems;
}
