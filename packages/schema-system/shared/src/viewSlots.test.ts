import { describe, expect, it } from 'vitest';

import type { SchemaNode, TemplateSchema } from './types';
import {
  collectViewSlots,
  expandViewSlots,
  fitOf,
  refusedChoice,
  slotCandidates,
  slotOfViewId,
  slotOwnViews,
  type SlotView,
  slotViewId,
  slotViewStarter,
  viewBody,
} from './viewSlots';

const view = (id: string, draws: unknown, body: SchemaNode = { type: 'we-text', children: [id] }): SlotView => ({
  id,
  schema: {
    schemaVersion: 1,
    meta: { name: id, description: '', icon: '', role: 'view', draws },
    ...body,
  } as TemplateSchema,
});

const slot = (props: Record<string, unknown>): SchemaNode => ({
  type: '$viewSlot',
  props: {
    id: 'flow',
    label: 'Flow',
    accepts: { subject: 'record', entity: 'Workflow' },
    subject: { $: "{ type: 'record', entity: 'Workflow', id: navigation.params.flow }" },
    default: { type: 'we-text', children: ['the template’s own'] },
    ...props,
  },
});

/** The `$if` chain under a slot, as [condition, what it draws] pairs, the fallback last. */
function chain(node: SchemaNode): [string | null, unknown][] {
  const out: [string | null, unknown][] = [];
  let at = (node.children as SchemaNode[])[0];
  while (at?.type === '$if') {
    const props = at.props as { condition: { $: string }; then: SchemaNode; else?: SchemaNode };
    out.push([props.condition.$, props.then]);
    at = props.else as SchemaNode;
  }
  out.push([null, at]);
  return out;
}

describe('a view as a node', () => {
  it('sheds the template\u2019s bookkeeping, a bundle\u2019s provenance included, and keeps its root', () => {
    const body = viewBody({
      id: 'project-management--goals',
      schemaVersion: 1,
      meta: { name: 'Goals' },
      source: { bundle: 'project-management', version: '1.0.0', piece: 'goals' },
      type: 'Column',
      children: [],
    } as unknown as TemplateSchema);
    expect(body).toEqual({ type: 'Column', children: [] });
  });
});

describe('what fits a slot', () => {
  it('matches the subject type, and the entity and kind where both name one', () => {
    expect(fitOf({ subject: 'space' }, { subject: 'space' }, 'subject')).toBe('');
    expect(fitOf({ subject: 'agent' }, { subject: 'space' }, 'subject')).toBeNull();
    expect(fitOf({ subject: 'record', entity: 'Workflow' }, { subject: 'record', entity: 'Workflow' }, 's')).toBe('');
    expect(fitOf({ subject: 'record', entity: 'Post' }, { subject: 'record', entity: 'Workflow' }, 's')).toBeNull();
    // A view for any record fits a slot for one entity.
    expect(fitOf({ subject: 'record' }, { subject: 'record', entity: 'Workflow' }, 's')).toBe('');
    expect(
      fitOf(
        { subject: 'record', entity: 'CollectionBlock', kind: 'post' },
        { subject: 'record', entity: 'CollectionBlock', kind: 'call' },
        's',
      ),
    ).toBeNull();
  });

  it('asks the subject at render time where the slot takes any record', () => {
    expect(fitOf({ subject: 'record', entity: 'CollectionBlock', kind: 'call' }, { subject: 'record' }, 's')).toBe(
      "s.entity == 'CollectionBlock' && s.kind == 'call'",
    );
  });

  it('offers only the views that say they draw what the slot hands over', () => {
    const views = [
      view('flowchart', [{ subject: 'record', entity: 'Workflow' }]),
      view('globe', [{ subject: 'space' }]),
      view('untyped', undefined),
    ];
    expect(slotCandidates({ subject: 'record', entity: 'Workflow' }, views).map((c) => c.view.id)).toEqual([
      'flowchart',
    ]);
  });
});

describe('expanding a slot', () => {
  const views = [view('flowchart', [{ subject: 'record', entity: 'Workflow' }]), view('globe', [{ subject: 'space' }])];

  it('binds the subject once around everything the slot can show', () => {
    const out = expandViewSlots(slot({}), views);
    expect(out).toMatchObject({
      type: '$each',
      props: { items: { $: "[{ type: 'record', entity: 'Workflow', id: navigation.params.flow }]" }, as: 'subject' },
    });
  });

  it('asks the reader’s choice first, then the community’s, then draws the template’s default', () => {
    const steps = chain(expandViewSlots(slot({}), views));
    expect(steps.map(([condition]) => condition)).toEqual([
      "navigation.params['view-flow'] == 'flowchart'",
      "navigation.params['view-flow'] == 'slot:flow'",
      "spaceSettings.currentSpace.slotViews['flow'] == 'flowchart'",
      "spaceSettings.currentSpace.slotViews['flow'] == 'slot:flow'",
      null,
    ]);
    expect(steps[4][1]).toMatchObject({
      props: { 'data-we-view': 'slot:flow', 'data-we-view-name': 'Flow' },
      children: [{ type: 'we-text', children: ['the template’s own'] }],
    });
  });

  it('marks a chosen view for the editor as the view it is', () => {
    const [[, drawn]] = chain(expandViewSlots(slot({}), views));
    expect(drawn).toMatchObject({ props: { 'data-we-view': 'flowchart', 'data-we-view-name': 'flowchart' } });
  });

  it('keys the community’s choice by type, and checks the fit, where the slot takes any record', () => {
    const record = slot({ id: 'record', accepts: { subject: 'record' } });
    const calls = [view('call-page', [{ subject: 'record', entity: 'CollectionBlock', kind: 'call' }])];
    const steps = chain(expandViewSlots(record, calls));
    expect(steps[0][0]).toBe(
      "navigation.params['view-record'] == 'call-page' && (subject.entity == 'CollectionBlock' && subject.kind == 'call')",
    );
    expect(steps[2][0]).toContain("slotViews['record:' + subject.entity + (subject.kind ? ':' + subject.kind : '')]");
  });

  it('shows the view of the subject’s shape that suits a panel, after the choices, in a slot that says byShape', () => {
    const shaped = (id: string, contexts?: ('page' | 'panel')[]): SlotView => {
      const made = view(id, [{ subject: 'record', entity: 'WorkItem' }]);
      return contexts ? { ...made, schema: { ...made.schema, meta: { ...made.schema.meta!, contexts } } } : made;
    };
    const inspector = slot({ id: 'inspector', accepts: { subject: 'record' }, byShape: true });
    const steps = chain(
      expandViewSlots(inspector, [
        shaped('page-only', ['page']),
        shaped('work-item', ['page', 'panel']),
        shaped('plain'),
      ]),
    );
    const conditions = steps.map(([condition]) => condition);
    // After the reader's and the community's choices, before the template's own page; only for a panel view.
    expect(conditions.slice(-2)).toEqual(["subject.entity == 'WorkItem'", null]);
    expect(conditions.filter((condition) => condition && !condition.includes('navigation.params'))).toContain(
      "subject.entity == 'WorkItem'",
    );
    expect(steps[steps.length - 2][1]).toMatchObject({ props: { 'data-we-view': 'work-item' } });
    // Only the panel view is asked by shape: a page-only view and one with no contexts, for the same type,
    // are left to the explicit choices.
    expect(conditions.filter((condition) => condition === "subject.entity == 'WorkItem'")).toHaveLength(1);
    // A slot that does not say byShape draws its default, whatever panel views there are.
    const plain = chain(
      expandViewSlots(slot({ id: 'inspector', accepts: { subject: 'record' } }), [shaped('work-item', ['panel'])]),
    );
    expect(plain.map(([condition]) => condition)).not.toContain("subject.entity == 'WorkItem'");
  });

  it('takes a default named by view id', () => {
    const steps = chain(expandViewSlots(slot({ default: 'flowchart' }), views));
    expect(steps[steps.length - 1][1]).toMatchObject({ props: { 'data-we-view': 'flowchart' } });
    expect(steps.map(([condition]) => condition).join()).not.toContain('slot:flow');
  });

  it('keeps the identity of the nodes of a default it draws as a view', () => {
    const steps = chain(expandViewSlots(slot({ default: { id: 'page', type: 'we-text' } }), views));
    expect(steps[steps.length - 1][1]).toMatchObject({ children: [{ id: 'page', type: 'we-text' }] });
  });

  it('lets a reader choose the slot’s own page over the community’s choice', () => {
    const out = JSON.stringify(expandViewSlots(slot({}), views));
    expect(out.indexOf("view-flow'] == 'slot:flow'")).toBeLessThan(out.indexOf("slotViews['flow'] == 'flowchart'"));
  });

  it('expands a slot wherever it is written, and leaves a tree without one alone', () => {
    const tree = { type: 'Column', children: [{ type: '$if', props: { condition: true, then: slot({}) } }] };
    const out = expandViewSlots(tree, views) as unknown as { children: { props: { then: SchemaNode } }[] };
    expect(out.children[0].props.then.type).toBe('$each');

    const plain = { type: 'Column', children: [] };
    expect(expandViewSlots(plain, views)).toBe(plain);
  });

  it('expands a slot inside another slot’s default', () => {
    const outer = slot({ default: { type: 'Column', children: [slot({ id: 'inner' })] } });
    expect(JSON.stringify(expandViewSlots(outer, views))).not.toContain('$viewSlot');
  });
});

describe('a slot’s own page as a view', () => {
  it('is a built-in view that is named for the slot and draws what it accepts', () => {
    const [own] = slotOwnViews(slot({ default: { id: 'page', type: 'Column', children: ['x'] } }));
    expect(own.id).toBe(slotViewId('flow'));
    expect(slotOfViewId(own.id)).toBe('flow');
    expect(own.schema.meta).toMatchObject({
      name: 'Flow',
      role: 'view',
      draws: [{ subject: 'record', entity: 'Workflow' }],
    });
    expect(own.schema).toMatchObject({ type: 'Column', children: ['x'] });
    // The node’s own id is not the view’s: a template’s id names the template.
    expect(own.schema.id).toBeUndefined();
  });

  it('fits the slot it is the page of, and no other', () => {
    const [own] = slotOwnViews(slot({}));
    expect(slotCandidates({ subject: 'record', entity: 'Workflow' }, [own])).toHaveLength(1);
    expect(slotCandidates({ subject: 'space' }, [own])).toHaveLength(0);
  });

  it('is found in every slot of a tree, once, for any template', () => {
    const tree = { type: 'Row', children: [slot({}), slot({ id: 'canvas', accepts: { subject: 'space' } }), slot({})] };
    expect(slotOwnViews(tree).map((view) => view.id)).toEqual(['slot:flow', 'slot:canvas']);
  });

  it('is not made for a slot whose default is a view that exists already', () => {
    expect(slotOwnViews(slot({ default: 'flowchart' }))).toEqual([]);
    expect(slotOfViewId('flowchart')).toBeNull();
  });

  it('is drawn when chosen, and the choice is kept by the pool as well as by the slot', () => {
    const own = slotOwnViews(slot({}));
    const steps = chain(expandViewSlots(slot({}), own));
    expect(steps.map(([condition]) => condition).filter((c) => c?.includes('slot:flow'))).toHaveLength(2);
  });
});

describe('listing slots', () => {
  it('lists each slot once, in the order written', () => {
    const tree = {
      type: 'Row',
      children: [slot({}), slot({ id: 'canvas', label: 'Canvas', accepts: { subject: 'space' } }), slot({})],
    };
    expect(collectViewSlots(tree)).toEqual([
      { id: 'flow', label: 'Flow', accepts: { subject: 'record', entity: 'Workflow' }, offered: true },
      { id: 'canvas', label: 'Canvas', accepts: { subject: 'space' }, offered: true },
    ]);
  });

  it("offers the slots the template's meta names, first, in its order and under its names", () => {
    const tree = {
      meta: { viewSlots: [{ id: 'canvas', label: 'Main view' }, { id: 'missing' }] },
      type: 'Row',
      children: [slot({}), slot({ id: 'canvas', label: 'Canvas', accepts: { subject: 'space' } })],
    };
    expect(collectViewSlots(tree)).toEqual([
      { id: 'canvas', label: 'Main view', accepts: { subject: 'space' }, offered: true },
      { id: 'flow', label: 'Flow', accepts: { subject: 'record', entity: 'Workflow' }, offered: false },
    ]);
  });
});

describe('a choice that cannot show', () => {
  const views = [
    view('flowchart', [{ subject: 'record', entity: 'Workflow' }]),
    view('globe', [{ subject: 'space' }]),
    view('call-room', [{ subject: 'record', entity: 'CollectionBlock', kind: 'call' }]),
  ];
  const flow = { label: 'Flow', accepts: { subject: 'record' as const, entity: 'Workflow' } };

  it('is nothing for a view that fits', () => {
    expect(refusedChoice(flow, views, 'flowchart')).toBeNull();
  });

  it('says what the view draws and what the slot shows', () => {
    expect(refusedChoice(flow, views, 'globe')).toBe(
      '“globe” draws the space, and Flow shows a Workflow, so it shows its own view.',
    );
  });

  it('says so for a view that is not here', () => {
    expect(refusedChoice(flow, views, 'nope')).toContain('There is no view “nope” here');
  });

  it('judges a slot for any record by the record it shows', () => {
    const page = { label: 'Record page', accepts: { subject: 'record' as const } };
    expect(refusedChoice(page, views, 'call-room', { entity: 'CollectionBlock', kind: 'call' })).toBeNull();
    expect(refusedChoice(page, views, 'call-room', { entity: 'CollectionBlock', kind: 'post' })).toBe(
      '“call-room” draws a call, and Record page shows a post, so it shows its own view.',
    );
  });
});

describe('a new view for a slot', () => {
  it('draws what the slot hands over, is a valid view, and shows its subject', () => {
    const starter = slotViewStarter({ name: 'Flowchart', accepts: { subject: 'record', entity: 'Workflow' } });
    expect(starter.meta).toMatchObject({
      name: 'Flowchart',
      role: 'view',
      draws: [{ subject: 'record', entity: 'Workflow' }],
    });
    expect(slotCandidates({ subject: 'record', entity: 'Workflow' }, [{ id: 'x', schema: starter }])).toHaveLength(1);
    expect(JSON.stringify(starter)).toContain('subject.id');
  });
});

describe('a view made for one slot', () => {
  const accepts = { subject: 'space' as const };
  const plan = view('goals', [{ subject: 'space', slot: 'plan' }]);
  const any = view('globe', [{ subject: 'space' }]);

  it('is offered by that slot alone', () => {
    expect(fitOf({ subject: 'space', slot: 'plan' }, accepts, 'subject', 'plan')).toBe('');
    expect(fitOf({ subject: 'space', slot: 'plan' }, accepts, 'subject', 'canvas')).toBeNull();
  });

  it('is compared by type alone when no slot is asked', () => {
    expect(fitOf({ subject: 'space', slot: 'plan' }, accepts, 'subject')).toBe('');
  });

  it('is left out of the candidates of another slot, and a view with no slot is in every one', () => {
    const ids = (slotId: string) => slotCandidates(accepts, [plan, any], 'subject', slotId).map((c) => c.view.id);
    expect(ids('plan')).toEqual(['goals', 'globe']);
    expect(ids('canvas')).toEqual(['globe']);
  });

  it('says it is made for another part when chosen elsewhere, and nothing where it is made for', () => {
    const canvas = { id: 'canvas', label: 'Canvas', accepts };
    expect(refusedChoice(canvas, [plan], 'goals')).toBe(
      '“goals” is made for another part of the space, so Canvas shows its own view.',
    );
    expect(refusedChoice({ ...canvas, id: 'plan', label: 'Plan' }, [plan], 'goals')).toBeNull();
  });
});
