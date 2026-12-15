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
import { FLOW, STEPS, workFlow } from './model.ts';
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
  it('has five steps in order and five moves', () => {
    expect(workFlow.name).toBe(FLOW);
    expect(workFlow.entities).toEqual(['WorkItem']);
    expect(workFlow.states.map((s) => s.name)).toEqual([...STEPS]);
    expect(workFlow.transitions.map((t) => `${t.from} → ${t.name} → ${t.to}`)).toEqual([
      'Backlog → Make ready → Ready',
      'Ready → Start → Doing',
      'Doing → Ask for review → Review',
      'Review → Finish → Done',
      'Review → Send back → Doing',
    ]);
    for (const state of workFlow.states) expect(state.hint, `${state.name} has no hint`).toBeTruthy();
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

  it('has views that are valid once its shapes are known', () => {
    const context = withEntities(buildValidationContext(contextData), ['StateOfAffair', 'WorkItem']);
    const errors = planViews.flatMap((view) =>
      validateSemantic(view, context)
        .errors.filter((e) => e.severity === 'error')
        .map((e) => `${view.id}: ${e.path}: ${e.message}`),
    );
    expect(errors).toEqual([]);
  });

  it('has views that say they draw the space, so the plan slot can take them', () => {
    for (const view of planViews) {
      expect(view.meta.role).toBe('view');
      // Only the plan slot offers them: the other parts that show the space do not.
      expect(view.meta.draws).toContainEqual({ subject: 'space', slot: 'plan' });
      expect(view.meta.name).toBeTruthy();
      expect(view.meta.icon).toBeTruthy();
    }
  });

  it('has the lists on their own, and a page for one record inside the lists that open it', () => {
    const metaOf = (id: string) => planViews.find((v) => v.id === id)!.meta;
    for (const list of ['goals', 'backlog', 'board']) {
      expect(metaOf(list).draws).toEqual([{ subject: 'space', slot: 'plan' }]);
      expect(metaOf(list).within).toBeUndefined();
    }
    // A page for a record draws that shape, so the record page and the inspector find it, and says where it sits.
    expect(metaOf('goal').draws).toEqual([
      { subject: 'record', entity: 'StateOfAffair' },
      { subject: 'space', slot: 'plan' },
    ]);
    expect(metaOf('goal').within).toEqual(['project-management--goals']);
    expect(metaOf('item').draws).toEqual([
      { subject: 'record', entity: 'WorkItem' },
      { subject: 'space', slot: 'plan' },
    ]);
    expect(metaOf('item').within).toEqual(['project-management--backlog', 'project-management--board']);
  });

  it('has every parent it names among its own views, so the sidebar can nest it', () => {
    const ids = planViews.map((view) => `${BUNDLE_ID}--${view.id}`);
    for (const view of planViews) for (const parent of view.meta.within ?? []) expect(ids).toContain(parent);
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

/** The record a sub-view is about: its subject when it was handed one, else the address, as the view reads it. */
const recordId = (roots: Record<string, unknown>) => {
  const { subject, navigation } = roots as {
    subject: { type: string; id: string };
    navigation: { params: { item?: string; goal?: string } };
  };
  return subject.type === 'record' ? subject.id : (navigation.params.item ?? navigation.params.goal);
};

/** `handed`: the record is the subject, as the inspector and the record page hand it. Absent: the plan slot's. */
const roots = (params: Record<string, string> = {}, handed?: { entity: string; id: string }) => ({
  subject: handed ? { type: 'record', ...handed } : { type: 'space', id: 'space' },
  navigation: { params, spacePath: '/space/plan' },
  workflows: { runs: { [FLOW]: runs }, moves: { [FLOW]: {} } },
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
    const { texts, hrefs } = draw(itemView, roots({ item: item.id }));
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

  it('draws nothing of a work item when none is chosen, and says how to open one', () => {
    const { texts } = draw(itemView, roots());
    expect(texts).not.toContain('Link a second device from a QR code');
    expect(texts).toContain('Open a work item from the Backlog or the Board to see it here.');
  });

  it('draws the same work item when it is handed the record, as the inspector and the record page do', () => {
    const item = items.find((w) => w.title === 'Link a second device from a QR code')!;
    const opened = draw(itemView, roots({ item: item.id })).texts;
    const handed = draw(itemView, roots({}, { entity: 'WorkItem', id: item.id })).texts;
    // One body: all that differs is the way back to the Backlog (the first word drawn), which a record
    // handed over has no use for. "Backlog" is also a step, so the way back is the one extra.
    expect(opened[0]).toBe('Backlog');
    expect(handed).toEqual(opened.slice(1));
    expect(handed).toContain(item.title);
  });

  it('draws one goal: its path, its progress, the work under it and the smaller goals', () => {
    const goal = goals.find((g) => g.title === 'Identity works on every device')!;
    const { texts } = draw(goalView, roots({ goal: goal.id }));
    expect(texts).toContain(goal.title);
    expect(texts).toContain('Launch the open beta');
    expect(texts).toContain('Link a second device from a QR code');
    expect(texts).toContain('Goals');
    expect(texts).toContain('Add work item');
    // A leaf goal is not broken down yet, and says so.
    const leafGoal = goals.find((g) => g.title === 'Sign in with a passkey on a new phone');
    if (leafGoal) expect(draw(goalView, roots({ goal: leafGoal.id })).texts).toContain('Not broken down yet.');
  });

  it('draws a goal handed as the record without the way back to the Goals page', () => {
    const goal = goals.find((g) => g.title === 'Identity works on every device')!;
    const { texts } = draw(goalView, roots({}, { entity: 'StateOfAffair', id: goal.id }));
    expect(texts).toContain(goal.title);
    expect(texts).not.toContain('Goals');
    expect(draw(goalView, roots()).texts).toContain('Open a goal from the Goals page to see it here.');
  });
});
