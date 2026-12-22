/**
 * A workflow being written, as a template holds it: opened, changed one command at a time, drawn,
 * and what saving it writes. What each edit does to the lanes is `workflowDraft.test.ts`'s; this is
 * what the template sees of them — a refused command keeps the draft as it was and says why, which is
 * what keeps a form open holding what was typed.
 */
import type { WorkflowDefinition } from '@we/backend-shared';
import { describe, expect, it } from 'vitest';

import {
  workflowDefinition,
  workflowDraftApply,
  workflowDraftOpen,
  workflowDraftView,
  type WorkflowEdit,
} from '../src/shared/sources/workflowEdit';

const opened = (): WorkflowEdit => workflowDraftOpen({ preset: 'blank', label: 'Design review' })!;
const run = (edit: WorkflowEdit, command: Record<string, unknown>) => workflowDraftApply({ edit, command })!;

describe('opening a workflow to write', () => {
  it('names a new one from what was typed, for tasks unless told otherwise', () => {
    const edit = opened();
    expect(edit.saved).toBeNull();
    expect(edit.refused).toBe('');
    expect(edit.draft).toMatchObject({ name: 'DesignReview', entities: ['TaskBlock'] });
    expect(workflowDraftOpen({ preset: 'proposal', label: '', entities: ['CollectionBlock'] })!.draft.name).toBe(
      'NewWorkflow',
    );
  });

  it('opens a saved one as lanes, and nothing that does not read as lanes', () => {
    const definition: WorkflowDefinition = {
      name: 'Review',
      entities: [],
      states: [{ name: 'draft' }, { name: 'published' }],
      transitions: [{ from: 'draft', to: 'published' }],
    };
    const edit = workflowDraftOpen({ definition })!;
    expect(edit.saved).toEqual(definition);
    expect(workflowDraftView({ edit })!.dirty).toBe(false);
    expect(
      workflowDraftOpen({
        definition: { ...definition, transitions: [{ from: 'published', to: 'draft' }] },
      }),
    ).toBeNull();
    expect(workflowDraftOpen({ definition: 'Review' })).toBeNull();
    expect(workflowDraftOpen({ preset: 'kanban' })).toBeNull();
  });
});

describe('a command', () => {
  it('applied, answers the next draft with nothing refused', () => {
    const edit = run(opened(), { op: 'addStep', lane: 0, label: 'Review', after: 'start' });
    expect(edit.refused).toBe('');
    expect(edit.draft.model.lanes[0].states).toEqual(['start', 'review', 'done']);
  });

  it('refused, keeps the draft exactly as it was and says why', () => {
    const before = run(opened(), { op: 'addStep', lane: 0, label: 'Review', after: 'start' });
    const after = run(before, { op: 'addStep', lane: 0, label: 'Review', after: 'start' });
    expect(after.draft).toEqual(before.draft);
    expect(after.refused).toBe('There is already a step called "Review".');
    // The next change that is made clears it.
    expect(run(after, { op: 'setHint', hint: 'Checked first.' }).refused).toBe('');
  });

  it('changes a step’s name, hint and approvals as one, so a refusal changes none of them', () => {
    const edit = run(opened(), { op: 'updateStep', name: 'start', label: 'Done', hint: 'Begun', approvals: 2 });
    expect(edit.refused).toBe('There is already a step called "Done".');
    expect(edit.draft.states).toEqual({});
    const made = run(opened(), { op: 'updateStep', name: 'start', label: 'Begun', hint: 'Started', approvals: 2 });
    expect(made.draft.states.begun).toEqual({
      hint: 'Started',
      requires: [{ kind: 'approvals', count: 2 }],
    });
  });

  // The key alone would read the same in words; what matters is the record it asks for.
  it('stores "a comment" as a reply post, said in words', () => {
    const edit = run(opened(), { op: 'addEvidence', name: 'done', entity: 'comment', via: 'responses' });
    const done = workflowDraftView({ edit })!.steps.find((s) => s.name === 'done')!;
    expect(done.requires).toContain('at least 1 comment in response to it');
    expect(done.evidence).toEqual([expect.objectContaining({ entity: 'CollectionBlock', via: 'responses' })]);
    const removed = run(edit, { op: 'removeEvidence', name: 'done', index: 0 });
    expect(workflowDraftView({ edit: removed })!.steps.find((s) => s.name === 'done')!.evidence).toEqual([]);
  });

  it('keeps a saved workflow’s name', () => {
    const definition = workflowDefinition({ edit: opened() })!;
    const edit = workflowDraftOpen({ definition })!;
    expect(run(edit, { op: 'setLabel', label: 'Other' }).refused).toBe('A saved workflow keeps its name.');
  });

  it('it does not know, or an edit that is not one, changes nothing', () => {
    const edit = opened();
    expect(run(edit, { op: 'paint' })).toEqual(edit);
    expect(workflowDraftApply({ edit: null, command: { op: 'setHint', hint: 'x' } })).toBeNull();
  });
});

describe('the draft, drawn', () => {
  it('says a new one is dirty, and an edited one only once it differs', () => {
    expect(workflowDraftView({ edit: opened() })).toMatchObject({ isNew: true, dirty: true, label: 'Design review' });
    const saved = workflowDraftOpen({ definition: workflowDefinition({ edit: opened() }) })!;
    expect(workflowDraftView({ edit: saved })!.dirty).toBe(false);
    expect(workflowDraftView({ edit: run(saved, { op: 'setHint', hint: 'Now with a hint' }) })!.dirty).toBe(true);
  });

  it('lists a name another workflow has as a problem, for a new one only', () => {
    const view = workflowDraftView({ edit: opened(), workflows: [{ name: 'DesignReview' }] })!;
    expect(view.problems).toEqual(['There is already a workflow called "Design review".']);
  });

  it('lists every move saving it writes, for a diagram', () => {
    const edit = opened();
    const view = workflowDraftView({ edit })!;
    const written = workflowDefinition({ edit })!.transitions;
    expect(view.moves.map((m) => [m.from, m.to])).toEqual(written.map((t) => [t.from, t.to]));
    expect(view.moves.length).toBeGreaterThan(0);
    expect(view.moves[0]).toMatchObject({ id: `${written[0].from}>${written[0].to}` });
    expect(view.moves[0].fromLabel).toBeTruthy();
  });

  it('gives every lane and step an id, so drawn rows keep their place', () => {
    const view = workflowDraftView({ edit: run(opened(), { op: 'addBranch', from: 'start', label: 'Side' }) })!;
    expect(view.lanes.map((l) => (l as unknown as { id: string }).id)).toEqual(['lane:0', 'lane:1']);
    expect(view.lanes[1].steps.map((s) => (s as unknown as { id: string }).id)).toEqual(['step:1:0']);
    // By place, so renaming a step changes no id.
    const renamed = workflowDraftView({ edit: run(opened(), { op: 'renameStep', name: 'start', label: 'Begun' }) })!;
    expect(renamed.lanes[0].steps.map((s) => (s as unknown as { id: string }).id)).toEqual(['step:0:0', 'step:0:1']);
  });

  it('reads an approval rule’s kind by the space’s name for it', () => {
    const edit = run(opened(), { op: 'updateStep', name: 'done', approvals: 2, kind: 'reviewer' });
    const done = workflowDraftView({ edit, labels: [{ slug: 'reviewer', name: 'Reviewers' }] })!.steps.find(
      (s) => s.name === 'done',
    )!;
    expect(done.approverLabel).toBe('Reviewers');
  });
});

describe('a saved flow, opened', () => {
  const saved: WorkflowDefinition = {
    name: 'Delivery',
    entities: ['ActionItem'],
    hint: 'Who does what.',
    states: [{ name: 'identified' }, { name: 'committed' }, { name: 'done' }],
    transitions: [
      { from: 'committed', to: 'done', name: 'Finish' },
      { from: 'identified', to: 'committed', name: 'Commit' },
    ],
  };

  it('is not changed until something is, whatever order its moves were saved in', () => {
    const view = workflowDraftView({ edit: workflowDraftOpen({ definition: saved }) })!;
    expect(view.dirty).toBe(false);
  });

  it('keeps what its moves are called, drawn and saved', () => {
    const edit = workflowDraftOpen({ definition: saved })!;
    expect(workflowDraftView({ edit })!.moves.map((m) => m.name)).toEqual(['Commit', 'Finish']);
    expect(workflowDefinition({ edit })!.transitions.find((t) => t.to === 'done')?.name).toBe('Finish');
  });
});
