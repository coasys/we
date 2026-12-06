import { describe, expect, it } from 'vitest';

import type { SchemaNode, TemplateSchema } from './types';
import {
  collectViewSlots,
  expandViewSlots,
  fitOf,
  refusedChoice,
  slotCandidates,
  type SlotView,
  slotViewStarter,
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
      "spaceSettings.currentSpace.slotViews['flow'] == 'flowchart'",
      null,
    ]);
    expect(steps[2][1]).toEqual({ type: 'we-text', children: ['the template’s own'] });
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
    expect(steps[1][0]).toContain("slotViews['record:' + subject.entity + (subject.kind ? ':' + subject.kind : '')]");
  });

  it('takes a default named by view id', () => {
    const steps = chain(expandViewSlots(slot({ default: 'flowchart' }), views));
    expect(steps[2][1]).toMatchObject({ props: { 'data-we-view': 'flowchart' } });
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

describe('listing slots', () => {
  it('lists each slot once, in the order written', () => {
    const tree = {
      type: 'Row',
      children: [slot({}), slot({ id: 'canvas', label: 'Canvas', accepts: { subject: 'space' } }), slot({})],
    };
    expect(collectViewSlots(tree)).toEqual([
      { id: 'flow', label: 'Flow', accepts: { subject: 'record', entity: 'Workflow' } },
      { id: 'canvas', label: 'Canvas', accepts: { subject: 'space' } },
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
