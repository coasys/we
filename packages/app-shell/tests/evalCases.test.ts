/**
 * The context eval's cases, checked without a model.
 *
 * A case is only a measurement if doing nothing fails it and doing it right passes it. So for every
 * case: the untouched template fails the check, and the hand-written reference solution passes the
 * check and validates. A case that broke either would score every strategy the same for reasons
 * that have nothing to do with context.
 */
import { judgeTemplate, templateIssues } from '@we/agent-tools';
import {
  buildValidationContext,
  compactDefinitions,
  contextData,
  ensureNodeIds,
  expandDefinitions,
} from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import { EVAL_CASES, EVAL_TEMPLATES, nodes as allNodes, scaleOf, startingTemplate } from '../eval/cases';
import { validationErrors } from '../eval/score';

const context = buildValidationContext(contextData);

describe('the eval’s starting templates', () => {
  it.each(EVAL_TEMPLATES)('%s validates', (template) => {
    expect(validationErrors(startingTemplate(template), context)).toEqual([]);
  });

  /*
    The large suite only measures what it claims to while a `large` template is actually large.
    `trello` is imported live, so somebody could gut it and every case here would go on passing
    against a template that no longer exercises the template half of the budget at all.
  */
  it.each(EVAL_TEMPLATES.filter((t) => scaleOf(t) === 'large'))('%s is big enough to be worth it', (template) => {
    expect(JSON.stringify(startingTemplate(template)).length).toBeGreaterThan(20_000);
  });

  it('has a case at each scale', () => {
    const scales = new Set(EVAL_CASES.map((c) => scaleOf(c.template)));
    expect([...scales].sort()).toEqual(['large', 'small']);
  });

  /*
    One id must mean one place, and on a real template only compaction makes that true.

    An authored template aliases — a fragment called twice with the same arguments returns the
    same object — so `ensureNodeIds` over an authored tree hands the same id to several positions:
    62 of them on trello, 343 on workshop. The editor never does that, because it compacts first
    and compaction gives every use its own `$ref`. That ordering is the whole reason ids are
    trustworthy, and it is one line in the editing session's `sendMessage` (`@we/editor/session`)
    with nothing holding it in place.

    This fails if the two steps are ever swapped, or if something new numbers a tree it has not
    compacted — which is a live risk for anything that builds a skeleton or an outline to send.
    Getting it wrong is the #248 failure again: a patch resolving to a different node from the one
    the model meant, landing plausibly enough that a green suite says nothing.
  */
  /*
    The shared-shape case is only a shared-shape case while the shape is shared.

    `trello-card-radius` means something because the four cards are one definition: editing it
    changes all four, and patching one use leaves three behind. If the template were edited so the
    cards stopped being identical, compaction would stop hoisting them, every use would become
    independent, and the case would quietly turn into "change four separate nodes" — still
    passable, no longer about anything.
  */
  it('trello’s cards really are one shape, which is what its case is about', () => {
    const { schema } = compactDefinitions(startingTemplate('trello'));
    const refs = allNodes(schema).filter((n) => n.type === '$ref');
    const used = new Map<string, number>();
    for (const ref of refs) {
      const def = (ref.props as { def?: string } | undefined)?.def ?? '';
      used.set(def, (used.get(def) ?? 0) + 1);
    }
    expect(Math.max(...used.values())).toBeGreaterThanOrEqual(4);
  });

  it.each(EVAL_TEMPLATES)('%s: the editor’s compact-then-number order gives every position its own id', (template) => {
    const numbered = ensureNodeIds(compactDefinitions(startingTemplate(template)).schema);
    const ids = allNodes(numbered)
      .map((n) => (n as { id?: string }).id)
      .filter((id): id is string => typeof id === 'string');
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('each eval case', () => {
  it('has a unique id', () => {
    expect(new Set(EVAL_CASES.map((c) => c.id)).size).toBe(EVAL_CASES.length);
  });

  describe.each(EVAL_CASES.map((c) => [c.id, c] as const))('%s', (_id, evalCase) => {
    it('fails when nothing is done', () => {
      expect(evalCase.check(startingTemplate(evalCase.template))).not.toBe(true);
    });

    it('passes, and validates, when done by hand', () => {
      const start = startingTemplate(evalCase.template);
      const solved = evalCase.solve(start);
      expect(evalCase.check(solved)).toBe(true);
      expect(validationErrors(solved, context, start)).toEqual([]);
    });

    /*
      The editor refuses an edit that brings in a new warning as well as an error, so a solution
      that only validates can still be one no model is allowed to write. That is how
      `delete-with-confirm` came to fail every run once the host began confirming deletes itself:
      the model wrote the case's dialog, was told it asked twice, and rightly took it out.
    */
    it('is an edit the editor would keep', () => {
      const start = startingTemplate(evalCase.template);
      const solved = evalCase.solve(start);
      expect(judgeTemplate(solved, context, templateIssues(start, context))?.message).toBeUndefined();
    });

    /*
      The harness's own payload is transparent to the check.

      A run now works on a compacted tree, as the editor does, and is scored on the expanded one.
      A check walks the tree looking for what the case asked for, so it would find nothing in a
      `$ref` — and every case would fail for a reason that has nothing to do with the model. This
      is the step between, asserted on its own, so a fault there cannot be read as a result.
    */
    it('survives the compaction the harness sends through', () => {
      const start = startingTemplate(evalCase.template);
      const solved = evalCase.solve(start);
      const roundTripped = expandDefinitions(compactDefinitions(structuredClone(solved)).schema);
      expect(evalCase.check(roundTripped as typeof solved)).toBe(true);
      expect(validationErrors(roundTripped, context, start)).toEqual([]);
    });
  });
});
