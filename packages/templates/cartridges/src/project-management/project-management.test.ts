/**
 * The project-management bundle: its two classes, its flow, and that each of its four views draws
 * the seed data — Alice, Bob and Carol planning an open beta, with links under
 * `https://github.com/example/app/`.
 */
import {
  buildValidationContext,
  contextData,
  evaluateExpression,
  listFunctions,
  parseExpression,
  readBundle,
  type SchemaNode,
  type SchemaProp,
  validateSemantic,
  withEntities,
} from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import { cartridgeBundles } from '../bundles.ts';
import { BUNDLE_ID, flatten, projectManagementBundle, projectManagementShapes } from './index.ts';
import { DROPPED, FLOW, STEPS, workFlow } from './model.ts';
import { backlogView, boardView, goalsView, goalView, itemView, planViews } from './views.ts';

type Entity = {
  extends?: string;
  extractable?: boolean;
  interpretationHint?: string;
  display?: { label?: string };
  properties: Record<string, { type: string; predicate: string; interpretationHint?: string; options?: string[] }>;
  relations?: Record<
    string,
    {
      target: string;
      cardinality: string;
      predicate: string;
      containment?: boolean;
      interpretationHint?: string;
      ordered?: boolean;
    }
  >;
};

const entityOf = (name: string): Entity => {
  const shape = projectManagementShapes.find((s) => s.name === name)!;
  return (shape.manifest as { entities: Record<string, Entity> }).entities[name];
};

describe('the classes', () => {
  it('shows people "Goal" and "Work item" while the stored classes keep their names', () => {
    expect(entityOf('StateOfAffair').display?.label).toBe('Goal');
    expect(entityOf('WorkItem').display?.label).toBe('Work item');
    expect(projectManagementShapes.map((s) => s.name)).toEqual(['StateOfAffair', 'WorkItem']);
  });

  it('tells the AI a goal is a StateOfAffair with modality "intention"', () => {
    const hint = entityOf('StateOfAffair').interpretationHint ?? '';
    expect(hint).toContain('StateOfAffair');
    expect(hint).toContain('modality "intention"');
    expect(entityOf('StateOfAffair').properties.modality.interpretationHint).toContain('"intention" for a goal');
  });

  it('shows no description that names the internal class', () => {
    for (const shape of projectManagementShapes) expect(shape.description).not.toMatch(/state of affair/i);
  });

  it('has the State of Affairs class on its soa:// predicates, extending WeNode', () => {
    const soa = entityOf('StateOfAffair');
    expect(soa.extends).toBe('WeNode');
    expect(soa.extractable).toBe(true);
    expect(Object.fromEntries(Object.entries(soa.properties).map(([k, v]) => [k, v.predicate]))).toEqual({
      title: 'soa://title',
      modality: 'soa://modality',
      description: 'soa://description',
      status: 'soa://status',
      confidence: 'soa://confidence',
      priority: 'soa://priority',
      assignee: 'soa://assignee',
      tags: 'soa://tags',
      source: 'soa://source',
    });
    expect(soa.properties.modality.options).toEqual(['belief', 'observation', 'intention', 'vision', 'plan', 'skill']);
  });

  it('is the goal tree by containment, with no second tree relation', () => {
    const { children, ...links } = entityOf('StateOfAffair').relations!;
    expect(children).toMatchObject({ containment: true, ordered: true, cardinality: 'many' });
    expect(Object.keys(links).sort()).toEqual(
      ['blocks', 'contradicts', 'enables', 'refines', 'requires', 'same', 'similar', 'supports'].sort(),
    );
    // Every one is many-valued and keeps the predicate SoA v1 gives it; rel_parent is the containment.
    for (const [name, link] of Object.entries(links)) {
      expect(link).toMatchObject({ target: 'StateOfAffair', cardinality: 'many', predicate: `soa://rel_${name}` });
    }
    expect(JSON.stringify(entityOf('StateOfAffair'))).not.toContain('rel_parent');
  });

  it('has the work item: priority, rank, size, owner, due and link, under a node', () => {
    const item = entityOf('WorkItem');
    expect(item.extends).toBe('WeNode');
    expect(Object.keys(item.properties).sort()).toEqual(
      ['description', 'due', 'link', 'owner', 'priority', 'rank', 'size', 'title'].sort(),
    );
    expect(item.properties.priority.options).toEqual(['urgent', 'high', 'medium', 'low']);
    expect(item.properties.size.options).toEqual(['S', 'M', 'L']);
    expect(item.properties.rank.type).toBe('number');
  });

  it('keeps the two on separate predicates, so no property of one reads as the other', () => {
    const soa = Object.values(entityOf('StateOfAffair').properties).map((p) => p.predicate);
    const work = Object.values(entityOf('WorkItem').properties).map((p) => p.predicate);
    expect(soa.filter((p) => work.includes(p))).toEqual([]);
  });

  it('says how to read every class, property and relation', () => {
    for (const name of ['StateOfAffair', 'WorkItem']) {
      const entity = entityOf(name);
      expect(entity.interpretationHint, `${name} has no hint`).toBeTruthy();
      for (const [prop, spec] of Object.entries(entity.properties)) {
        expect(spec.interpretationHint, `${name}.${prop} has no hint`).toBeTruthy();
      }
      for (const [rel, spec] of Object.entries(entity.relations ?? {})) {
        expect(spec.interpretationHint, `${name}.${rel} has no hint`).toBeTruthy();
      }
    }
  });
});

describe('the Work flow', () => {
  it('has five steps in order, a Dropped state and a move into it from every step not finished', () => {
    expect(workFlow.name).toBe(FLOW);
    expect(workFlow.entities).toEqual(['WorkItem']);
    expect(workFlow.states.map((s) => s.name)).toEqual([...STEPS, DROPPED]);
    expect(workFlow.transitions.map((t) => `${t.from} → ${t.name} → ${t.to}`)).toEqual([
      'Backlog → Make ready → Ready',
      'Ready → Start → Doing',
      'Doing → Ask for review → Review',
      'Review → Finish → Done',
      'Review → Send back → Doing',
      'Backlog → Drop → Dropped',
      'Ready → Drop → Dropped',
      'Doing → Drop → Dropped',
      'Review → Drop → Dropped',
    ]);
    for (const state of workFlow.states) expect(state.hint, `${state.name} has no hint`).toBeTruthy();
  });
});

describe('Dropped', () => {
  const into = workFlow.transitions.filter((t) => t.to === DROPPED);

  it('is reachable from every state that is not final, with nothing required first', () => {
    const finals = new Set(['Done', DROPPED]);
    const from = workFlow.states.filter((s) => !finals.has(s.name)).map((s) => s.name);
    expect(into.map((t) => t.from)).toEqual(from);
    for (const move of into) expect(move).not.toHaveProperty('requires');
    expect(workFlow.states.find((s) => s.name === DROPPED)).not.toHaveProperty('requires');
  });

  it('is where work ends, with no move out of it or out of Done', () => {
    expect(workFlow.transitions.filter((t) => t.from === DROPPED || t.from === 'Done')).toEqual([]);
  });

  it('is no column on the board, and not a step in the list of steps', () => {
    expect([...STEPS]).not.toContain(DROPPED);
    const { texts } = draw(boardView, roots());
    expect(texts).not.toContain(DROPPED);
  });
});

describe('the bundle', () => {
  const bundle = projectManagementBundle();

  it('reads cleanly, as its own bundle with shapes, a flow and its views and nothing else', () => {
    const read = readBundle(JSON.parse(JSON.stringify(bundle)));
    expect(read.problems).toEqual([]);
    expect(bundle.id).toBe('project-management');
    expect(bundle.name).toBe('Project management');
    expect(bundle.recordTypes?.map((t) => t.name)).toEqual(['StateOfAffair', 'WorkItem']);
    expect(bundle.workflows?.map((f) => f.name)).toEqual(['Work']);
    expect(bundle.templates?.map((t) => t.id)).toEqual(['goals', 'goal', 'backlog', 'board', 'item']);
    expect(bundle.app).toBeUndefined();
    expect(bundle.theme).toBeUndefined();
    expect(bundle.display).toEqual({ spaces: 'theirs' });
  });

  it('is one of the bundles built into a deployment', () => {
    expect(cartridgeBundles().map((b) => b.id)).toContain(BUNDLE_ID);
  });

  it('has views that are valid as the bundle carries them, once its shapes are known', () => {
    const context = withEntities(buildValidationContext(contextData), ['StateOfAffair', 'WorkItem']);
    const errors = (bundle.templates ?? []).flatMap((view) =>
      validateSemantic(view, context)
        .errors.filter((e) => e.severity === 'error')
        .map((e) => `${view.id}: ${e.path}: ${e.message}`),
    );
    expect(errors).toEqual([]);
  });

  it('has views that say what they draw, and are views', () => {
    for (const view of planViews) {
      expect(view.meta.role).toBe('view');
      expect(view.meta.draws?.length).toBeGreaterThan(0);
      expect(view.meta.name).toBeTruthy();
      expect(view.meta.icon).toBeTruthy();
    }
  });

  it('has the lists draw the space in the plan slot, and a page for one record draw that record only', () => {
    const metaOf = (id: string) => planViews.find((v) => v.id === id)!.meta;
    for (const list of ['goals', 'backlog', 'board']) {
      // Only the plan slot offers them: the other parts that show the space do not.
      expect(metaOf(list).draws).toEqual([{ subject: 'space', slot: 'plan' }]);
      expect(metaOf(list).contexts).toBeUndefined();
    }
    // A page for a record draws that shape, so the record page and the inspector find it. A page for one
    // record does not draw the space.
    expect(metaOf('goal').draws).toEqual([{ subject: 'record', entity: 'StateOfAffair' }]);
    expect(metaOf('item').draws).toEqual([{ subject: 'record', entity: 'WorkItem' }]);
    // Both suit a page and the inspector, so the inspector shows them for a record of their shape.
    expect(metaOf('goal').contexts).toEqual(['page', 'panel']);
    expect(metaOf('item').contexts).toEqual(['page', 'panel']);
    for (const view of planViews) expect(view.meta).not.toHaveProperty('within');
  });

  it('has views that read the record as subject.id, never the address', () => {
    for (const view of [goalView, itemView]) {
      const source = JSON.stringify(view);
      expect(source).not.toContain('navigation.params');
      expect(source).not.toContain('setParam');
      expect(source).toContain('subject.id');
    }
  });

  // The desktop app has no browser Back: the record page carries its own, as the generic page does.
  // Only there: in the inspector the page is beside the canvas it was opened on.
  it('gives a page for one record a Back of its own on the record page only', () => {
    for (const view of [goalView, itemView]) {
      const back = (view.children as SchemaNode[])[0] as {
        type: string;
        props: { condition: { $: string }; then: unknown };
      };
      expect(back.type).toBe('$if');
      expect(back.props.condition.$).toBe("'record' in navigation.segments");
      expect(JSON.stringify(back.props.then)).toContain('"$invoke":"navigation.back"');
    }
  });

  it('opens every item and goal with navigation.navigate to the record page, never setParam', () => {
    type Invoke = { $invoke?: string; args?: unknown[] };
    /** Every invocation in a view, wherever it sits. */
    const invokes = (value: unknown, found: Invoke[] = []): Invoke[] => {
      if (Array.isArray(value)) value.forEach((entry) => invokes(entry, found));
      else if (value && typeof value === 'object') {
        if (typeof (value as Invoke).$invoke === 'string') found.push(value as Invoke);
        Object.values(value).forEach((entry) => invokes(entry, found));
      }
      return found;
    };
    const opens = (view: string) =>
      invokes(planViews.find((v) => v.id === view)).filter(
        (call) => call.$invoke === 'navigation.navigate' && String(call.args?.[0]).startsWith('~/record/'),
      );

    // The lists open work and goals, and the goal page opens its own work and its smaller goals.
    expect(opens('goals').map((call) => call.args?.[0])).toEqual(
      expect.arrayContaining(['~/record/WorkItem', '~/record/StateOfAffair']),
    );
    expect(opens('backlog').map((call) => call.args?.[0])).toContain('~/record/WorkItem');
    expect(opens('board').map((call) => call.args?.[0])).toContain('~/record/WorkItem');
    expect(opens('goal').map((call) => call.args?.[0])).toEqual(
      expect.arrayContaining(['~/record/WorkItem', '~/record/StateOfAffair']),
    );
    // Each link names the record's id as the query, which is the address the record page reads.
    for (const view of planViews)
      for (const call of opens(view.id))
        expect(call.args?.[1]).toEqual({ $: expect.stringMatching(/^\{ query: \{ id: \w+\.id \} \}$/) });

    // No view sets a parameter to open a record, and a pressed row never targets `view-plan` for one.
    for (const view of planViews)
      for (const call of invokes(view).filter((entry) => entry.$invoke === 'navigation.setParam'))
        expect(['item', 'goal']).not.toContain(call.args?.[0]);
  });
});

// ─── Drawing the views with the seed data ───────────────────────────────────────────────────────

const { goals, items } = flatten();

/** The Work flow as the store holds it: one run per work item, at the step the seed puts it. */
const runs = items.map((item) => ({ record: item.id, state: item.at }));

interface Drawn {
  /** Every string drawn, in order: text, badges, button labels. */
  texts: string[];
  /** Every address a link points at. */
  hrefs: string[];
}

/**
 * Draw a view the way the renderer does, down to what a person reads: `$if` picks a branch, `$each`
 * repeats, and every `{ $ }` is evaluated over the store roots a space gives. Text and links are
 * collected; nothing is styled.
 */
function draw(
  view: SchemaNode,
  roots: Record<string, unknown>,
  local: Record<string, unknown> = {},
  /** The space's records: the seed's, or what it holds before anyone has added any. */
  data: { goals: unknown[]; items: unknown[] } = { goals, items },
): Drawn {
  const out: Drawn = { texts: [], hrefs: [] };
  const state = {
    ...Object.fromEntries(
      Object.entries((view as { $localState?: Record<string, { initial?: unknown }> }).$localState ?? {}).map(
        ([key, spec]) => [key, spec.initial],
      ),
    ),
    ...local,
  };
  const queries = (view as { $queries?: Record<string, unknown> }).$queries ?? {};
  const lists: Record<string, unknown> = {
    goals: data.goals,
    items: data.items,
    one: [...(data.items as typeof items), ...(data.goals as typeof goals)].filter((w) => w.id === recordId(roots)),
  };
  for (const name of Object.keys(queries)) state[name] ??= lists[name] ?? [];

  const all: Record<string, unknown> = { ...roots, local: state };
  const evaluate = (source: string, scope: Record<string, unknown>) =>
    evaluateExpression(parseExpression(source), {
      root: (name) => ({ bound: name in scope || name in all, value: name in scope ? scope[name] : all[name] }),
      call: (name, args) =>
        listFunctions()
          .find((f) => f.name === name)
          ?.impl(args, { context: {}, stores: {} }),
    });
  const value = (prop: SchemaProp | undefined, scope: Record<string, unknown>): unknown =>
    prop && typeof prop === 'object' && !Array.isArray(prop) && '$' in prop
      ? evaluate((prop as { $: string }).$, scope)
      : prop;

  const walk = (node: unknown, scope: Record<string, unknown>): void => {
    if (node === null || node === undefined) return;
    if (typeof node === 'string') {
      out.texts.push(node);
      return;
    }
    if (Array.isArray(node)) return node.forEach((child) => walk(child, scope));
    const n = node as SchemaNode;
    if (typeof n !== 'object') return;
    if ('$' in n && typeof (n as { $?: unknown }).$ === 'string') {
      const v = evaluate((n as { $: string }).$, scope);
      if (v !== undefined && v !== null && v !== '') out.texts.push(String(v));
      return;
    }
    const props = (n.props ?? {}) as Record<string, SchemaProp>;
    if (n.type === '$if') {
      walk(value(props.condition, scope) ? props.then : props.else, scope);
      return;
    }
    if (n.type === '$each') {
      const list = (value(props.items, scope) as unknown[]) ?? [];
      list.forEach((entry, index) => {
        walk(n.children, { ...scope, [String(props.as)]: entry, index });
      });
      return;
    }
    if (n.type === 'we-link') {
      const href = value(props.href, scope);
      if (href) out.hrefs.push(String(href));
    }
    if (n.type === 'we-modal' || n.type === 'formModal') return;
    // A modal's dialog is closed until a button opens it, so its words are not on the page.
    if (props.open !== undefined && !value(props.open, scope)) return;
    walk(n.children, scope);
  };
  walk((view as { children?: unknown }).children, {});
  return out;
}

/** The record a page is about: its subject, as the view reads it. */
const recordId = (roots: Record<string, unknown>) => (roots as { subject: { id: string } }).subject.id;

/** `handed`: the record is the subject, as the inspector and the record page hand it. Absent: the plan slot's. */
const roots = (handed?: { entity: string; id: string }) => ({
  subject: handed ? { type: 'record', ...handed } : { type: 'space', id: 'space' },
  navigation: { params: {}, spacePath: '/space/plan' },
  workflows: { runs: { [FLOW]: runs }, moves: { [FLOW]: {} } },
});

describe('work a conversation suggested dropping, on the board', () => {
  const victim = items.find((w) => w.at === 'Doing')!;
  const drawn = (waiting: unknown[], own = 'did:me') => {
    const asked = runs.map((run) => (run.record === victim.id ? { ...run, waiting } : run));
    return draw(boardView, {
      ...roots(),
      workflows: { runs: { [FLOW]: asked }, moves: { [FLOW]: {} } },
      identity: { ownDids: [own] },
    });
  };
  const suggestion = { to: DROPPED, approvers: [], note: 'Said to be a duplicate of the launch task.' };

  it('says Suggested: move to Dropped, with the reason and the two actions', () => {
    const { texts } = drawn([suggestion]);
    expect(texts).toContain(`Suggested: move to ${DROPPED}`);
    expect(texts).toContain(suggestion.note);
    expect(texts).toContain('Accept');
    expect(texts).toContain('Dismiss');
  });

  it('says nothing where nothing is waiting, or somebody asked for the move themselves', () => {
    expect(drawn([]).texts).not.toContain('Accept');
    expect(drawn([{ ...suggestion, approvers: ['did:bob'] }]).texts).not.toContain('Accept');
  });

  it('does not offer it again to somebody who dismissed it', () => {
    expect(drawn([{ ...suggestion, rejecters: ['did:me'] }]).texts).not.toContain('Accept');
    expect(drawn([{ ...suggestion, rejecters: ['did:me'] }], 'did:other').texts).toContain('Accept');
  });

  it('accepts by asking for the move, and dismisses by voting against it', () => {
    const json = JSON.stringify(boardView);
    expect(json).toContain('"$invoke":"workflows.move","args":["Work",{"$":"item.id"},{"$":"ask.to"}]');
    expect(json).toContain('"$invoke":"workflows.reject","args":["Work",{"$":"item.id"},{"$":"ask.to"}]');
  });

  it('keeps dropped work out of the backlog and out of what a goal counts', () => {
    const asDropped = runs.map((run) => (run.record === victim.id ? { ...run, state: DROPPED } : run));
    const dropped = { ...roots(), workflows: { runs: { [FLOW]: asDropped }, moves: { [FLOW]: {} } } };
    expect(draw(backlogView, dropped).texts).not.toContain(victim.title);
    expect(draw(backlogView, roots()).texts).toContain(victim.title);
    expect(draw(goalsView, dropped).texts).toContain('2 of 14 done');
  });
});

describe('the four views, drawn with the seed data', () => {
  it('draws the goals as an outline: each goal, the work under it and how much is done', () => {
    const { texts } = draw(goalsView, roots());
    for (const goal of goals.slice(0, 6)) expect(texts).toContain(goal.title);
    expect(texts).toContain('Sign in with a passkey on a new phone');
    // A goal says how much of its work is done, counting the work in the goals under it.
    expect(texts).toContain('2 of 4 done'); // People can talk in a space
    expect(texts).toContain('2 of 15 done'); // Launch the open beta
    expect(texts).toContain('Add work item');
    // A grandchild shows in its own place, not only under the root.
    expect(texts).toContain('Draw goals as a tree on the canvas');
  });

  it('draws the backlog in rank order, without what is done, with its links', () => {
    const { texts, hrefs } = draw(backlogView, roots());
    const titles = items.filter((w) => w.at !== 'Done').map((w) => w.title);
    expect(titles).toHaveLength(13);
    const drawn = texts.filter((text) => titles.includes(text));
    expect(drawn).toEqual(titles);
    expect(texts).not.toContain('Join a call from a shared link');
    // The goal path under each title.
    expect(texts).toContain('Launch the open beta › Identity works on every device');
    expect(hrefs.length).toBeGreaterThan(5);
    for (const href of hrefs) expect(href.startsWith('https://github.com/example/app/')).toBe(true);
    expect(texts).toContain('#12');
    expect(texts).toContain('#47');
  });

  it('draws the board as the five steps of the Work flow, each with its cards', () => {
    const { texts } = draw(boardView, roots());
    for (const step of STEPS) expect(texts).toContain(step);
    // Doing holds three, and each card names its goal.
    expect(texts).toContain('Write the call down as a transcript');
    expect(texts).toContain('Show who is speaking');
    // The owners the filter offers are the people planning.
    for (const owner of ['Alice', 'Bob', 'Carol']) expect(texts).toContain(owner);
  });

  it('draws one work item with its step, link, owner, due date and goal', () => {
    const item = items.find((w) => w.title === 'Link a second device from a QR code')!;
    const { texts, hrefs } = draw(itemView, roots({ entity: 'WorkItem', id: item.id }));
    expect(texts).toContain(item.title);
    expect(texts).toContain(item.description);
    expect(hrefs).toContain('https://github.com/example/app/pull/47');
    expect(texts).toContain('#47');
    expect(texts).toContain('Bob');
    expect(texts).toContain('2026-12-16');
    expect(texts).toContain('Identity works on every device');
    // The five steps as buttons, to move it to any of them.
    for (const step of STEPS) expect(texts).toContain(step);
  });

  it('offers a new goal and a new work item where there is nothing yet, each saying what to do', () => {
    const none = { goals: [], items: [] };
    const goalsPage = draw(goalsView, roots(), {}, none).texts;
    expect(goalsPage).toContain('No goals yet. Add the first one.');
    expect(goalsPage).toContain('New goal');
    expect(draw(backlogView, roots(), {}, none).texts).toEqual(
      expect.arrayContaining(['New work item', 'No work yet. Add the first work item.']),
    );
    const boardPage = draw(boardView, roots(), {}, none).texts;
    expect(boardPage).toContain('No work yet. Add the first work item to the Backlog column.');
    // On the Backlog column, and nowhere else.
    expect(boardPage.filter((text) => text === 'New work item')).toHaveLength(1);
  });

  it('puts the ways to add on a goal, and keeps the New buttons when there is work', () => {
    expect(draw(goalsView, roots()).texts).toEqual(
      expect.arrayContaining(['New goal', 'Add a smaller goal', 'Add work item']),
    );
    expect(draw(backlogView, roots()).texts).toContain('New work item');
    expect(draw(boardView, roots()).texts).toContain('New work item');
  });

  it('makes a goal or a work item under no goal with the plain create op', () => {
    const creates = (view: SchemaNode) => {
      const found: { entity: unknown; hasParent: boolean }[] = [];
      const visit = (node: unknown): void => {
        if (Array.isArray(node)) return node.forEach(visit);
        if (!node || typeof node !== 'object') return;
        const n = node as { $invoke?: string; args?: unknown[] };
        if (n.$invoke === 'record.create') found.push({ entity: n.args?.[0], hasParent: n.args?.length === 3 });
        Object.values(node).forEach(visit);
      };
      visit(view);
      return found;
    };
    expect(creates(goalsView)).toEqual(
      expect.arrayContaining([
        { entity: 'WorkItem', hasParent: true },
        { entity: 'StateOfAffair', hasParent: true },
        { entity: 'StateOfAffair', hasParent: false },
      ]),
    );
    expect(creates(goalsView)).toHaveLength(3);
    for (const view of [backlogView, boardView])
      expect(creates(view)).toEqual([{ entity: 'WorkItem', hasParent: false }]);
  });

  it('draws nothing of a work item when it is handed no record', () => {
    const { texts } = draw(itemView, roots());
    expect(texts).not.toContain('Link a second device from a QR code');
  });

  it('draws one goal: its path, its progress, the work under it and the smaller goals', () => {
    const goal = goals.find((g) => g.title === 'Identity works on every device')!;
    const { texts } = draw(goalView, roots({ entity: 'StateOfAffair', id: goal.id }));
    expect(texts).toContain(goal.title);
    expect(texts).toContain('Launch the open beta');
    expect(texts).toContain('Link a second device from a QR code');
    expect(texts).toContain('Add work item');
    // A leaf goal is not broken down yet, and says so.
    const leafGoal = goals.find((g) => g.title === 'Sign in with a passkey on a new phone');
    if (leafGoal)
      expect(draw(goalView, roots({ entity: 'StateOfAffair', id: leafGoal.id })).texts).toContain(
        'Not broken down yet.',
      );
    // Handed no record it draws none.
    expect(draw(goalView, roots()).texts).not.toContain(goal.title);
  });
});
